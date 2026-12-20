package com.tryoutlayr.wear

import android.content.Intent
import java.time.ZonedDateTime

fun fixture(intent: Intent): Fixture? {
  val budget = when (intent.getStringExtra("fixture")) {
    "budget" -> true
    "week" -> false
    else -> return null
  }
  val screen = when (intent.getStringExtra("screen")) {
    "amount" -> Screen.Amount
    "category" -> Screen.Category
    else -> Screen.Today
  }
  val time = ZonedDateTime.now()
  val now = time.toInstant().toEpochMilli()
  val yesterday = time.minusDays(1).toInstant().toEpochMilli()
  val snapshot = Snapshot("""
    {
      "publishedAt":$now,"timeZone":null,"currency":"USD","todayLabel":"Today","todaySpent":"$93.00","zeroSpent":"$0.00",
      "applied":{"ids":[],"since":$yesterday},
      "money":{"symbol":"$","decimal":".","group":",","minorUnits":2,"cents":true},
      "budget":{"present":$budget,"isOverall":true,"name":"Monthly","periodLabel":"September","over":false,
        "remaining":"$1,018.59","remainingCaption":"left","percent":"74%","spentFraction":0.74,
        "elapsedFraction":0.37,"endsAt":${now + 19 * 86400000L}},
      "labels":{"recent":"Recent","all":"All","income":"Income","yesterday":"Yesterday","week":"Last 7 days",
        "spent":"spent","average":"Avg","empty":"Nothing logged yet"},
      "categories":[
        {"id":"food","name":"Groceries","income":false,"color":"#62C58D"},
        {"id":"dine","name":"Dining Out","income":false,"color":"#F4AD39"},
        {"id":"ride","name":"Transport","income":false,"color":"#68BFF5"},
        {"id":"fuel","name":"Fuel","income":false,"color":"#E79151"}
      ],
      "entries":[
        {"at":$now,"note":"GitHub","amount":"$4.00","income":false,"color":"#F2EFE8","rootCategoryId":"food"},
        {"at":$now,"note":"Nike","amount":"$89.00","income":false,"color":"#EC603B","rootCategoryId":"dine"},
        {"at":$yesterday,"note":"Lyft","amount":"$14.60","income":false,"color":"#68BFF5","rootCategoryId":"ride"},
        {"at":$yesterday,"note":"Costco","amount":"$186.77","income":false,"color":"#62C58D","rootCategoryId":"food"}
      ],
      "week":{"average":"$72.32","days":[
        {"label":"S","value":12},{"label":"M","value":30},{"label":"T","value":8},
        {"label":"W","value":42},{"label":"T","value":25},{"label":"F","value":201.37},{"label":"S","value":93}
      ]}
    }
  """)
  return Fixture(snapshot, screen, AmountEntry("18", "40"))
}
