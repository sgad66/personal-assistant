package com.personalassistant.mobile.ui

import com.personalassistant.mobile.data.PhoneFile
import java.io.ByteArrayOutputStream
import java.util.Base64
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import org.junit.Assert.*
import org.junit.Test

class RecordEditorTest {
    @Test fun acceptsDesktopDatesAndRejectsInvalidCalendarDays() {
        assertTrue(validDeadline(null))
        assertTrue(validDeadline("2026-12-28"))
        assertTrue(validDeadline("2026-12-28T13:00"))
        assertTrue(validDeadline("2026-12-28T13:00:00Z"))
        assertFalse(validDeadline("2026-02-29"))
        assertFalse(validDeadline("2026-02-28T24:05"))
    }

    @Test fun checklistUsesOnlyLiteralEvidenceAndStartsUnchecked() {
        val raw = "补上合照｜需附合照\n补上合照|需附合照\n多余要求｜凭空捏造\n只有描述"
        assertEquals("[ ] 补上合照｜需附合照", checklist(raw, "每组需附合照。"))
        assertThrows(IllegalArgumentException::class.java) { checklist(raw, "仅提交报告") }
    }

    @Test fun docxReadsOnlyMainDocumentAndLimitsBody() {
        val output = ByteArrayOutputStream()
        ZipOutputStream(output).use { zip ->
            zip.putNextEntry(ZipEntry("docProps/core.xml"))
            zip.write("ignore".toByteArray())
            zip.putNextEntry(ZipEntry("word/document.xml"))
            zip.write("<w:p><w:t>内容&amp;说明</w:t></w:p>".toByteArray())
        }
        val file = PhoneFile("测试.docx", Base64.getEncoder().encodeToString(output.toByteArray()))
        assertEquals("内容&说明\n", attachmentText(file))
        val huge = PhoneFile("a.txt", Base64.getEncoder().encodeToString("a".repeat(32001).toByteArray()))
        assertThrows(IllegalArgumentException::class.java) { attachmentText(huge) }
    }
}
