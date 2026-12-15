package com.personalassistant.mobile.capture

import android.app.Notification
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import androidx.core.app.NotificationCompat
import androidx.core.app.Person
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.personalassistant.mobile.net.WanRelayClient
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

@RunWith(AndroidJUnit4::class)
class CaptureDeviceTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext
    private val assistant = CaptureAssistant(context, WanRelayClient())
    private val now = System.currentTimeMillis()
    private val input = "明天下午四点到五点开项目例会"
    private val rules = MessageRules(wechat = true, qq = true, names = "测试甲", desktop = false, changedAt = now - 2000)

    @Test fun offlineRulesAndAndroidNotifications() = runBlocking {
        val me = Person.Builder().setName("我").build()
        val sender = Person.Builder().setName("测试甲").build()
        val other = Person.Builder().setName("测试乙").build()
        val style = NotificationCompat.MessagingStyle(me).setConversationTitle("课程群").setGroupConversation(true)
            .addMessage(input, now - 5000, sender)
            .addMessage(input, now - 1000, other)
            .addMessage(input, now, sender)
            .addMessage("收到", now, null as Person?)
        val notification = NotificationCompat.Builder(context, "fixture").setStyle(style).build()
        val msg = postedChats(rules, "com.tencent.mm", now, notification).single()
        assertEquals("测试甲", msg.sender)
        val analysis = assistant.analyze(msg.body, false, now, false)
        assertEquals("手机本地解析", analysis.engine)
        val book = CaptureBook(rules).receive(msg, analysis, emptyList(), now)
        val event = book.merge(emptyList(), now).single()
        assertEquals(16*60, event.startMinute)
        assertEquals(17*60, event.endMinute)
        assertEquals(1, event.dayOffset)
        val flat = NotificationCompat.Builder(context, "fixture").setContentTitle("测试乙").setContentText(input).build()
        assertTrue(postedChats(rules, "com.tencent.mobileqq", now, flat).isEmpty())
        val except = rules.copy(mode = SenderMode.EXCEPT)
        assertEquals("测试乙", postedChats(except, "com.tencent.mobileqq", now, flat).single().sender)
        flat.flags = flat.flags or Notification.FLAG_GROUP_SUMMARY
        assertTrue(postedChats(except, "com.tencent.mobileqq", now, flat).isEmpty())
    }

    @Test fun offlineChineseScreenshot() = runBlocking {
        val image = Bitmap.createBitmap(720, 520, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(image)
        canvas.drawColor(Color.WHITE)
        val brush = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.BLACK; textSize = 38f }
        listOf("会议通知", "主题：项目例会", "时间：明天 16:00 到 17:00", "地点：教学楼 302")
            .forEachIndexed { i, line -> canvas.drawText(line, 42f, 75f + 90f*i, brush) }
        val text = ScreenshotReader.text(image)
        assertTrue(text.contains("例会"))
        val analysis = assistant.analyze(text, true, now, false)
        assertEquals("手机本地解析", analysis.engine)
        val draft = analysis.drafts.single()
        assertTrue(draft.title.contains("例会"))
        assertTrue(draft.location.contains("302"))
        val start = Instant.ofEpochMilli(draft.startAt!!).atZone(ZoneId.systemDefault())
        assertEquals(LocalDate.now().plusDays(1), start.toLocalDate())
        assertEquals(16, start.hour)
        assertEquals(3600_000L, draft.endAt!! - draft.startAt)
    }

    @Test fun offlineTextBlackHoleCapture() = runBlocking {
        val snippet = "明天下午两点半到四点在图书馆305讨论课程设计"
        val analysis = assistant.analyze(snippet, false, now, false)
        assertEquals("手机本地解析", analysis.engine)
        val draft = analysis.drafts.single()
        assertTrue(draft.title.contains("课程设计") || draft.title.contains("讨论"))
        val start = Instant.ofEpochMilli(draft.startAt!!).atZone(ZoneId.systemDefault())
        assertEquals(LocalDate.now().plusDays(1), start.toLocalDate())
        assertEquals(14, start.hour)
        assertEquals(30, start.minute)
        assertEquals(90 * 60_000L, draft.endAt!! - draft.startAt)
    }
}
