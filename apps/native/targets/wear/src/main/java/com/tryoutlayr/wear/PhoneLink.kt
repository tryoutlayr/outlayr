package com.tryoutlayr.wear

import android.content.ComponentName
import android.content.Context
import android.net.Uri
import android.util.Log
import androidx.wear.watchface.complications.datasource.ComplicationDataSourceUpdateRequester
import com.google.android.gms.wearable.DataClient
import com.google.android.gms.wearable.DataEvent
import com.google.android.gms.wearable.DataEventBuffer
import com.google.android.gms.wearable.PutDataRequest
import com.google.android.gms.wearable.Wearable
import com.google.android.gms.wearable.WearableListenerService
import kotlinx.coroutines.flow.MutableStateFlow
import org.json.JSONArray
import org.json.JSONObject

private const val SNAPSHOT = "/outlayr/snapshot"
private const val PENDING = "pending"

class SnapshotService : WearableListenerService() {
  override fun onDataChanged(events: DataEventBuffer) {
    for (event in events) {
      if (event.type == DataEvent.TYPE_CHANGED && event.dataItem.uri.path == SNAPSHOT) {
        event.dataItem.data?.let { PhoneLink.get(this).receive(it.decodeToString()) }
      }
    }
  }
}

data class Ledger(val snapshot: Snapshot?, val pending: List<Write>)

class PhoneLink private constructor(private val context: Context, sample: Snapshot? = null) {
  companion object {
    private var instance: PhoneLink? = null

    @Synchronized
    fun get(context: Context): PhoneLink = instance ?: PhoneLink(context.applicationContext).also { instance = it }

    fun preview(context: Context, sample: Snapshot) = PhoneLink(context.applicationContext, sample)
  }

  private val prefs = if (sample == null) context.getSharedPreferences("watch", Context.MODE_PRIVATE) else null
  private val client by lazy { Wearable.getDataClient(context) }
  private val sending = mutableSetOf<String>()
  val ledger = MutableStateFlow(Ledger(
    sample ?: prefs?.getString(SNAPSHOT, null)?.let { runCatching { Snapshot(it) }.getOrNull() },
    JSONArray(prefs?.getString(PENDING, "[]") ?: "[]").run { List(length()) { Write(getJSONObject(it)) } },
  ))

  @Synchronized
  fun refresh() {
    if (prefs == null) return
    for (write in ledger.value.pending) {
      if (!prefs.getBoolean(write.id, false)) send(write)
    }
    client.getDataItems(Uri.parse("wear://*$SNAPSHOT"), DataClient.FILTER_LITERAL)
      .addOnSuccessListener { items ->
        try {
          for (item in items) item.data?.let { receive(it.decodeToString()) }
        } finally {
          items.release()
        }
      }
  }

  @Synchronized
  fun receive(raw: String) {
    if (prefs == null) return
    val snapshot = runCatching { Snapshot(raw) }.getOrNull() ?: return
    val current = ledger.value
    if (snapshot.publishedAt <= (current.snapshot?.publishedAt ?: 0)) return
    // Like the iOS watch: past the applied window, a write the Data Layer accepted is the phone's to keep.
    val (done, pending) = current.pending.partition {
      it.id in snapshot.applied || (it.date < snapshot.since && prefs.getBoolean(it.id, false))
    }
    val edit = prefs.edit().putString(SNAPSHOT, raw).putString(PENDING, encode(pending))
    done.forEach { edit.remove(it.id) }
    if (!edit.commit()) return
    ledger.value = Ledger(snapshot, pending)
    ComplicationDataSourceUpdateRequester.create(
      context, ComponentName(context, BudgetComplication::class.java)
    ).requestUpdateAll()
  }

  @Synchronized
  fun log(write: Write): Boolean {
    val current = ledger.value
    if (current.pending.any { it.id == write.id } || current.snapshot?.applied?.contains(write.id) == true) return true
    val pending = listOf(write) + current.pending
    if (prefs != null && !prefs.edit().putString(PENDING, encode(pending)).commit()) return false
    ledger.value = current.copy(pending = pending)
    if (prefs != null) send(write)
    return true
  }

  private fun encode(writes: List<Write>) = JSONArray(writes.map { it.json }).toString()

  private fun send(write: Write) {
    if (!sending.add(write.id)) return
    val message = JSONObject().put("type", "log").put("write", write.json)
    val request = PutDataRequest.create("/outlayr/write/${write.id}").setData(message.toString().toByteArray()).setUrgent()
    client.putDataItem(request).addOnCompleteListener { task ->
      synchronized(this) {
        sending.remove(write.id)
        // Once the Data Layer owns delivery, never recreate an item the phone may already have deleted.
        if (task.isSuccessful && ledger.value.pending.any { it.id == write.id }) {
          prefs?.edit()?.putBoolean(write.id, true)?.apply()
        } else if (!task.isSuccessful) {
          Log.w("PhoneLink", "Expense delivery deferred", task.exception)
        }
      }
    }
  }
}
