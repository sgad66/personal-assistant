package com.personalassistant.mobile.reminder

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.personalassistant.mobile.data.CacheStore

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED) {
            com.personalassistant.mobile.focus.FocusStorage.change(context) { it }
            val snapshot = CacheStore(context).loadSnapshot()
            ReminderScheduler.rescheduleAll(context, snapshot.events)
        }
    }
}
