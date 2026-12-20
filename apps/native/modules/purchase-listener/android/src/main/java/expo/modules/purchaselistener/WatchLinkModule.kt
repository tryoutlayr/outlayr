package expo.modules.purchaselistener

import android.content.Context
import android.net.Uri
import android.util.Log
import com.google.android.gms.wearable.CapabilityClient
import com.google.android.gms.wearable.DataClient
import com.google.android.gms.wearable.DataEvent
import com.google.android.gms.wearable.DataEventBuffer
import com.google.android.gms.wearable.DataItem
import com.google.android.gms.wearable.PutDataRequest
import com.google.android.gms.wearable.Wearable
import com.google.android.gms.wearable.WearableListenerService
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.lang.ref.WeakReference
import java.util.concurrent.Executors
import org.json.JSONObject

private const val WRITE_PREFIX = "/outlayr/write/"
private const val WATCH_CAPABILITY = "outlayr_wear"
private val recovery = Executors.newSingleThreadExecutor()
@Volatile private var module = WeakReference<WatchLinkModule>(null)

class WatchLinkModule : Module() {
  @Volatile private var latest: String? = null

  // A watch that installs Outlayr while the phone app sits idle would otherwise wait for the next publish.
  private val watchFound = CapabilityClient.OnCapabilityChangedListener { info ->
    val context = appContext.reactContext?.applicationContext
    val snapshot = latest
    if (context != null && snapshot != null && info.nodes.isNotEmpty()) put(context, snapshot)
  }

  override fun definition() = ModuleDefinition {
    Name("WatchLink")
    Events("pendingWrite")

    OnCreate {
      module = WeakReference(this@WatchLinkModule)
      appContext.reactContext?.let {
        Wearable.getCapabilityClient(it).addListener(watchFound, WATCH_CAPABILITY)
      }
    }

    OnDestroy {
      if (module.get() === this@WatchLinkModule) module.clear()
      appContext.reactContext?.let { Wearable.getCapabilityClient(it).removeListener(watchFound) }
    }

    OnActivityEntersForeground {
      val context = appContext.reactContext?.applicationContext ?: return@OnActivityEntersForeground
      // Unchanged items won't fire another event after a failed append.
      Wearable.getDataClient(context)
        .getDataItems(Uri.parse("wear://*$WRITE_PREFIX"), DataClient.FILTER_PREFIX)
        .addOnSuccessListener(recovery) { items ->
          try {
            for (item in items) receive(context, item)
          } finally {
            items.release()
          }
        }
    }

    Function("publish") { snapshot: String ->
      latest = snapshot
      val context = appContext.reactContext ?: return@Function
      // Only a phone paired with an Outlayr watch puts the ledger summary on the Data Layer.
      Wearable.getCapabilityClient(context).getCapability(WATCH_CAPABILITY, CapabilityClient.FILTER_ALL)
        .addOnSuccessListener { info -> if (info.nodes.isNotEmpty()) put(context, snapshot) }
      Unit
    }
  }
}

private fun put(context: Context, snapshot: String) {
  val request = PutDataRequest.create("/outlayr/snapshot").setData(snapshot.toByteArray()).setUrgent()
  Wearable.getDataClient(context).putDataItem(request)
    .addOnFailureListener { Log.w("WatchLink", "Snapshot delivery failed", it) }
}

class WatchWriteService : WearableListenerService() {
  override fun onDataChanged(events: DataEventBuffer) {
    for (event in events) {
      if (event.type == DataEvent.TYPE_CHANGED) receive(this, event.dataItem)
    }
  }
}

private fun receive(context: Context, item: DataItem) {
  val bytes = item.data ?: return
  val write = runCatching {
    val message = JSONObject(bytes.decodeToString())
    require(message.get("type") == "log")
    val raw = message.getJSONObject("write")
    val id = raw.get("id") as String
    require(id.isNotEmpty() && item.uri.path == WRITE_PREFIX + id)
    val amount = (raw.get("amount") as Number).toDouble()
    require(amount.isFinite() && amount > 0)
    JSONObject()
      .put("id", id)
      .put("amount", amount)
      .put("income", raw.get("income") as Boolean)
      .put("note", raw.get("note") as String)
      .put("category", raw.get("category") as String)
      .put("categoryId", raw.get("categoryId") as String)
      .put("date", raw.get("date") as Number)
  }.getOrNull() ?: return

  val saved = runCatching { PurchaseListenerStore.enqueueWatch(context, write) }
    .onFailure { Log.w("WatchLink", "Could not enqueue watch expense", it) }
  if (saved.getOrNull() != true) return
  Wearable.getDataClient(context).deleteDataItems(item.uri)
  module.get()?.sendEvent("pendingWrite")
}
