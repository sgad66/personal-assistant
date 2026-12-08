package com.personalassistant.mobile.ui

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaRecorder
import android.net.Uri
import android.os.Build
import android.util.Base64
import com.personalassistant.mobile.data.MobileAttachmentPayload
import java.io.ByteArrayOutputStream
import java.io.File

object ImageHelper {
    fun encodeFromUri(context: Context, uri: Uri): MobileAttachmentPayload? {
        val rawStream = context.contentResolver.openInputStream(uri) ?: return null
        val original = rawStream.use { BitmapFactory.decodeStream(it) } ?: return null
        val maxDim = 1600
        val width = original.width
        val height = original.height
        val scaled = if (width > maxDim || height > maxDim) {
            val ratio = maxDim.toFloat() / maxOf(width, height).toFloat()
            val nw = (width * ratio).toInt().coerceAtLeast(1)
            val nh = (height * ratio).toInt().coerceAtLeast(1)
            Bitmap.createScaledBitmap(original, nw, nh, true).also {
                if (it !== original) original.recycle()
            }
        } else {
            original
        }
        val out = ByteArrayOutputStream()
        scaled.compress(Bitmap.CompressFormat.JPEG, 85, out)
        scaled.recycle()
        val base64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
        return MobileAttachmentPayload(
            kind = "image",
            mimeType = "image/jpeg",
            fileName = "photo_${System.currentTimeMillis()}.jpg",
            base64 = base64
        )
    }
}

class VoiceRecorder(private val context: Context) {
    private var recorder: MediaRecorder? = null
    private var outputFile: File? = null
    private var startedAt: Long = 0L

    fun start(): Boolean {
        stopSilently()
        val file = File(context.cacheDir, "voice_${System.currentTimeMillis()}.m4a")
        val mr = if (Build.VERSION.SDK_INT >= 31) {
            MediaRecorder(context)
        } else {
            @Suppress("DEPRECATION")
            MediaRecorder()
        }
        return try {
            mr.setAudioSource(MediaRecorder.AudioSource.MIC)
            mr.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
            mr.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
            mr.setAudioSamplingRate(16000)
            mr.setAudioEncodingBitRate(64000)
            mr.setMaxDuration(60_000)
            mr.setOutputFile(file.absolutePath)
            mr.prepare()
            mr.start()
            recorder = mr
            outputFile = file
            startedAt = System.currentTimeMillis()
            true
        } catch (_: Exception) {
            try {
                mr.release()
            } catch (_: Exception) {
            }
            file.delete()
            false
        }
    }

    fun stopAndBuild(): MobileAttachmentPayload? {
        val mr = recorder ?: return null
        val file = outputFile
        recorder = null
        outputFile = null
        val duration = (System.currentTimeMillis() - startedAt).toInt().coerceIn(500, 60_000)
        try {
            mr.stop()
        } catch (_: Exception) {
            mr.release()
            file?.delete()
            return null
        }
        mr.release()
        if (file == null || !file.exists() || file.length() < 256L) {
            file?.delete()
            return null
        }
        val bytes = file.readBytes()
        file.delete()
        if (duration < 800) return null
        return MobileAttachmentPayload(
            kind = "voice",
            mimeType = "audio/mp4",
            fileName = "voice.m4a",
            base64 = Base64.encodeToString(bytes, Base64.NO_WRAP),
            durationMs = duration
        )
    }

    fun stopSilently() {
        try {
            recorder?.stop()
        } catch (_: Exception) {
        }
        try {
            recorder?.release()
        } catch (_: Exception) {
        }
        recorder = null
        outputFile?.delete()
        outputFile = null
    }
}
