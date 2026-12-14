package com.personalassistant.mobile.capture

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationManagerCompat
import com.personalassistant.mobile.data.ApiClient
import com.personalassistant.mobile.data.CacheStore
import com.personalassistant.mobile.data.MemoryView
import com.personalassistant.mobile.data.PairingStore
import com.personalassistant.mobile.data.ScheduleEvent
import com.personalassistant.mobile.data.changeEvent
import com.personalassistant.mobile.data.newMobileEventId
import com.personalassistant.mobile.reminder.ReminderScheduler
import com.personalassistant.mobile.widget.TimeWaterlineWidget
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import java.util.UUID

object IngestHelper {
    fun persistCandidateAndSyncAsync(context: Context, candidate: ParsedScheduleCandidate) {
        val cache = CacheStore(context)
        val eventId = newMobileEventId()
        val newEvent = ScheduleEvent(
            eventId = eventId,
            title = candidate.title,
            startAt = candidate.startAt,
            endAt = candidate.endAt,
            location = candidate.location,
            note = candidate.note,
            hasConflict = false,
            isDeadlineOnly = candidate.isDeadlineOnly,
            deadlineAt = candidate.deadlineAt
        )
        val saved = cache.updateSnapshot { it.changeEvent(eventId, newEvent) }
        ReminderScheduler.rescheduleAll(context, saved.events)
        TimeWaterlineWidget.updateAll(context)
    }

    fun persistFocusKnowledgeAndSyncAsync(context: Context, knowledge: FocusKnowledgeItem) {
        val now = System.currentTimeMillis()
        val cache = CacheStore(context)
        val kwText = knowledge.keywords.joinToString(" / ")
        val content = buildString {
            append("【").append(knowledge.sourceTag).append("】")
            append(knowledge.title)
            if (kwText.isNotBlank() && !knowledge.title.contains(kwText)) {
                append(" · ").append(kwText)
            }
        }.take(220)

        val memId = "loc_mem_${UUID.randomUUID().toString().take(8)}"
        val newMem = MemoryView(
            memoryId = memId,
            content = content,
            kind = "fact",
            source = "user",
            confidence = 1.0,
            pinned = true,
            createdAt = now,
            updatedAt = now
        )
        cache.updateSnapshot { cur ->
            cur.copy(
                memories = listOf(newMem) + cur.memories.filterNot { it.content == content },
                phoneOnly = cur.phoneOnly + memId
            )
        }

        CoroutineScope(Dispatchers.IO).launch {
            runCatching {
                val cfg = PairingStore(context).current()
                if (cfg.isPaired) {
                    ApiClient().createMemory(cfg, content, "fact")
                    cache.updateSnapshot { it.copy(phoneOnly = it.phoneOnly - memId) }
                }
            }
        }
    }
}

class QuickIngestReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val title = intent.getStringExtra(EXTRA_TITLE) ?: return
        val startAt = intent.getLongExtra(EXTRA_START, 0L)
        val endAt = intent.getLongExtra(EXTRA_END, 0L)
        if (startAt <= 0L || endAt <= startAt) return

        val location = intent.getStringExtra(EXTRA_LOCATION)
        val note = intent.getStringExtra(EXTRA_NOTE)
        val notifId = intent.getIntExtra(EXTRA_NOTIF_ID, 0)

        IngestHelper.persistCandidateAndSyncAsync(
            context.applicationContext,
            ParsedScheduleCandidate(
                title = title,
                startAt = startAt,
                endAt = endAt,
                location = location,
                note = note
            )
        )
        if (notifId != 0) {
            NotificationManagerCompat.from(context).cancel(notifId)
        }
    }

    companion object {
        const val EXTRA_TITLE = "title"
        const val EXTRA_START = "startAt"
        const val EXTRA_END = "endAt"
        const val EXTRA_LOCATION = "location"
        const val EXTRA_NOTE = "note"
        const val EXTRA_NOTIF_ID = "notifId"
    }
}
