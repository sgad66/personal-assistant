package com.personalassistant.mobile.capture

import android.content.ContentResolver
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.net.Uri
import android.os.Build
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.chinese.ChineseTextRecognizerOptions
import java.io.ByteArrayOutputStream
import java.util.Base64
import java.util.concurrent.TimeUnit
import kotlin.math.max

internal object ScreenshotReader {
    private fun sample(w: Int, h: Int): Int {
        require(w > 0 && h > 0)
        var scale = 1
        while (max(w, h) / scale > 3500 || w.toLong() * h / scale / scale > 5_000_000L) scale *= 2
        return scale
    }

    fun load(resolver: ContentResolver, uri: Uri): Bitmap {
        require(uri.scheme == ContentResolver.SCHEME_CONTENT)
        if (Build.VERSION.SDK_INT >= 28) {
            return ImageDecoder.decodeBitmap(ImageDecoder.createSource(resolver, uri)) { decoder, info, _ ->
                decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
                decoder.setTargetSampleSize(sample(info.size.width, info.size.height))
            }
        }
        val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, options) }
        options.inJustDecodeBounds = false
        options.inSampleSize = sample(options.outWidth, options.outHeight)
        return requireNotNull(resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, options) })
    }

    fun text(bitmap: Bitmap): String {
        val recognizer = TextRecognition.getClient(ChineseTextRecognizerOptions.Builder().build())
        try {
            val result = Tasks.await(recognizer.process(InputImage.fromBitmap(bitmap, 0)), 90, TimeUnit.SECONDS)
            val lines = result.textBlocks.flatMap { it.lines }.sortedBy { it.boundingBox?.centerY() ?: 0 }
            val rows = mutableListOf<MutableList<com.google.mlkit.vision.text.Text.Line>>()
            for (line in lines) {
                val last = rows.lastOrNull()
                val previous = last?.firstOrNull()?.boundingBox
                val rect = line.boundingBox
                if (previous != null && rect != null && rect.centerY() - previous.centerY() < minOf(rect.height(), previous.height()) * 0.55) {
                    last.add(line)
                } else rows.add(mutableListOf(line))
            }
            return rows.joinToString("\n") { row ->
                row.sortedBy { it.boundingBox?.left }.joinToString(" ") { it.text }
            }.take(8000).trim()
        } finally {
            recognizer.close()
        }
    }

    fun jpeg(bitmap: Bitmap): String? {
        val longest = max(bitmap.width, bitmap.height)
        for (limit in listOf(2000, 1280, 900)) {
            val factor = minOf(1f, limit.toFloat() / longest)
            val sized = Bitmap.createScaledBitmap(bitmap, max(1, (bitmap.width * factor).toInt()),
                max(1, (bitmap.height * factor).toInt()), true)
            val stream = ByteArrayOutputStream()
            val ok = sized.compress(Bitmap.CompressFormat.JPEG, 86, stream)
            if (sized !== bitmap) sized.recycle()
            if (ok && stream.size() <= 480_000) return Base64.getEncoder().encodeToString(stream.toByteArray())
        }
        return null
    }
}
