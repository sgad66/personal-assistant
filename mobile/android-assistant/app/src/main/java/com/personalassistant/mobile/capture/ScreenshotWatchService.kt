package com.personalassistant.mobile.capture

import android.Manifest
import android.annotation.SuppressLint
import android.app.*
import android.content.*
import android.content.pm.PackageManager
import android.database.ContentObserver
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.MediaStore
import android.provider.Settings
import android.view.DragEvent
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.WindowManager
import android.widget.FrameLayout
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleRegistry
import androidx.lifecycle.setViewTreeLifecycleOwner
import androidx.savedstate.SavedStateRegistryController
import androidx.savedstate.SavedStateRegistryOwner
import androidx.savedstate.setViewTreeSavedStateRegistryOwner
import com.personalassistant.mobile.MainActivity
import com.personalassistant.mobile.data.LocalStore
import com.personalassistant.mobile.model.WanStatus
import com.personalassistant.mobile.ui.BlackHoleDrop
import com.personalassistant.mobile.ui.BlackHoleOrb
import com.personalassistant.mobile.ui.theme.PaAndroidTheme
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.util.UUID
import kotlin.math.hypot
import kotlin.math.roundToInt

/**
 * Pure floating small black hole overlay for both screenshots/images and text.
 * - No screen recording; watches freshly saved MediaStore screenshots only when photo permission is granted.
 * - Idle mode shows only a tiny transparent spinning black hole orb at the screen edge (no card).
 * - Accepts cross-app system drag & drop of text or images directly into the small black hole.
 * - Tapping the orb reads clipboard text/image via a transparent focus bridge and pops it out beside the orb.
 */
class ScreenshotWatchService : Service(), SavedStateRegistryOwner {
    private val lifecycleRegistry = LifecycleRegistry(this)
    override val lifecycle: Lifecycle get() = lifecycleRegistry
    private val saved = SavedStateRegistryController.create(this)
    override val savedStateRegistry get() = saved.savedStateRegistry
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val mainHandler = Handler(Looper.getMainLooper())
    private val images = MediaStore.Images.Media.EXTERNAL_CONTENT_URI
    private val wm by lazy { getSystemService(WindowManager::class.java) }
    private val store by lazy { LocalStore(applicationContext) }

    private sealed interface ActiveItem {
        data class Photo(val bitmap: Bitmap) : ActiveItem
        data class Text(val text: String) : ActiveItem
    }

    private var container: FrameLayout? = null
    private var composeView: ComposeView? = null
    private var params: WindowManager.LayoutParams? = null
    private var observerRegistered = false
    private var check: Job? = null
    private var hintJob: Job? = null
    private var since = 0L
    private var lastId = -1L

    private val activeItem = MutableStateFlow<ActiveItem?>(null)
    private val dragAgitation = MutableStateFlow(0f)
    private val swallowTrigger = MutableStateFlow(0)
    private val orbHint = MutableStateFlow<String?>(null)
    private val holeOnRight = MutableStateFlow(true)
    private val preferredMode = MutableStateFlow(ShareMode.OCR)
    private val persistentOrb = MutableStateFlow(true)

    private var orbCenterY = -1
    private var pendingDropAfterSwallow: Drop? = null

    private val observer = object : ContentObserver(Handler(Looper.getMainLooper())) {
        override fun onChange(selfChange: Boolean) { scheduleCheck() }
    }
    private val receiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            check?.cancel()
            clearActive()
            pending = null
        }
    }

    override fun onCreate() {
        super.onCreate()
        saved.performRestore(null)
        lifecycleRegistry.currentState = Lifecycle.State.RESUMED
    }

    override fun onBind(intent: Intent?) = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == STOP || !ready(this)) {
            stopSelf()
            return START_NOT_STICKY
        }
        if (active.value) {
            ensureMediaObserver()
            syncOverlayWindow()
            return START_NOT_STICKY
        }
        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel(CHANNEL, "小黑洞悬浮窗", NotificationManager.IMPORTANCE_LOW))
        val stopAction = PendingIntent.getService(
            this, 16, Intent(this, javaClass).setAction(STOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val home = PendingIntent.getActivity(this, 17, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val notification = NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_menu_gallery)
            .setContentTitle("时屿 · 小黑洞悬浮窗已开启")
            .setContentText("拖入文字/截图，或点按小黑洞吸入剪贴板")
            .setContentIntent(home)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "停止", stopAction)
            .setOngoing(true).setSilent(true).setShowWhen(false).build()
        try {
            startForeground(7104, notification)
            ContextCompat.registerReceiver(this, receiver, IntentFilter(Intent.ACTION_SCREEN_OFF), ContextCompat.RECEIVER_NOT_EXPORTED)
            since = System.currentTimeMillis() / 1000
            ensureMediaObserver()
            instance = this
            active.value = true
            scope.launch {
                store.captures.collect { book ->
                    preferredMode.value = book.shareMode
                    val prev = persistentOrb.value
                    persistentOrb.value = book.persistentOrb
                    if (prev != book.persistentOrb || container == null) {
                        syncOverlayWindow()
                    }
                }
            }
            syncOverlayWindow()
        } catch (_: Exception) {
            stopSelf()
        }
        return START_NOT_STICKY
    }

    private fun ensureMediaObserver() {
        if (!observerRegistered && canRead(this)) {
            runCatching {
                contentResolver.registerContentObserver(images, true, observer)
                observerRegistered = true
            }
        }
    }

    private fun unlocked() = getSystemService(PowerManager::class.java).isInteractive &&
        !getSystemService(KeyguardManager::class.java).isKeyguardLocked

    private fun effectiveMode(forText: Boolean): ShareMode {
        val online = CaptureConnection.relay.status.value == WanStatus.CONNECTED
        if (!online) return ShareMode.LOCAL
        val pref = preferredMode.value
        return if (forText && pref == ShareMode.IMAGE) ShareMode.OCR else pref
    }

    // onChange often fires once for a pending row and once when it becomes readable.
    private fun scheduleCheck() {
        if (!active.value || !unlocked()) return
        if (!ready(this)) {
            stopSelf()
            return
        }
        if (!canRead(this)) return
        check?.cancel()
        check = scope.launch {
            delay(260)
            if (!ready(this@ScreenshotWatchService)) {
                stopSelf()
                return@launch
            }
            if (!canRead(this@ScreenshotWatchService)) return@launch
            val previous = lastId
            val result = withContext(Dispatchers.IO) {
                runCatching { latest(previous) }.getOrNull()
            } ?: return@launch
            lastId = result.first
            if (unlocked()) presentItem(ActiveItem.Photo(result.second))
        }
    }

    private fun latest(previous: Long): Pair<Long, Bitmap>? {
        val cutoff = maxOf(since, System.currentTimeMillis() / 1000 - 20)
        val fields = arrayOf("_id", "_display_name", "bucket_display_name")
        val where = "date_added >= ? AND _id > ?" + if (Build.VERSION.SDK_INT >= 29) " AND is_pending = 0" else ""
        contentResolver.query(images, fields, where, arrayOf(cutoff.toString(), previous.toString()), "_id DESC")?.use { rows ->
            while (rows.moveToNext()) {
                val id = rows.getLong(0)
                if (!isScreenshot(rows.getString(1).orEmpty(), rows.getString(2).orEmpty())) continue
                val uri = ContentUris.withAppendedId(images, id)
                return id to ScreenshotReader.load(contentResolver, uri)
            }
        }
        return null
    }

    private fun presentItem(item: ActiveItem) {
        orbHint.value = null
        activeItem.value = item
        syncOverlayWindow()
    }

    private fun clearActive() {
        activeItem.value = null
        syncOverlayWindow()
    }

    private fun showTransientHint(message: String) {
        hintJob?.cancel()
        orbHint.value = message
        syncOverlayWindow()
        hintJob = scope.launch {
            delay(2_400)
            orbHint.value = null
            syncOverlayWindow()
        }
    }

    private fun onClipboardResult(photo: Bitmap?, text: String?) {
        if (!active.value || !unlocked()) return
        when {
            photo != null -> presentItem(ActiveItem.Photo(photo))
            !text.isNullOrBlank() -> presentItem(ActiveItem.Text(text.trim().take(8000)))
            else -> showTransientHint("先复制文字或截屏，长按可选图")
        }
    }

    private fun requestClipboardGrab() {
        if (!unlocked()) return
        val nonce = UUID.randomUUID().toString()
        clipboardNonce = nonce
        val intent = Intent(this, BlackHoleBridgeActivity::class.java)
            .setAction(BlackHoleBridgeActivity.ACTION_GRAB_CLIPBOARD)
            .putExtra(BlackHoleBridgeActivity.EXTRA_NONCE, nonce)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION or Intent.FLAG_ACTIVITY_EXCLUDE_FROM_RECENTS)
        runCatching { startActivity(intent) }.onFailure {
            clipboardNonce = null
            showTransientHint("拖入文字或截图到小黑洞")
        }
    }

    private fun openImagePicker() {
        val intent = Intent(this, MainActivity::class.java)
            .setAction(ACTION_PICK_IMAGE)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        runCatching { startActivity(intent) }
    }

    private fun screenMetrics(): Triple<Int, Int, Float> {
        val dm = resources.displayMetrics
        return Triple(dm.widthPixels, dm.heightPixels, dm.density)
    }

    private fun defaultOrbCenterY(screenH: Int, density: Float): Int {
        if (orbCenterY < 0) orbCenterY = (screenH * 0.62f).roundToInt()
        val topPad = (80 * density).roundToInt()
        val bottomPad = (120 * density).roundToInt()
        orbCenterY = orbCenterY.coerceIn(topPad, (screenH - bottomPad).coerceAtLeast(topPad))
        return orbCenterY
    }

    @SuppressLint("ClickableViewAccessibility")
    private fun syncOverlayWindow() {
        val item = activeItem.value
        val hint = orbHint.value
        val shouldShow = item != null || persistentOrb.value
        if (!shouldShow) {
            removeOverlay()
            return
        }
        val (screenW, screenH, density) = screenMetrics()
        val centerY = defaultOrbCenterY(screenH, density)
        val margin = (4 * density).roundToInt()
        val right = holeOnRight.value

        val (winW, winH) = when {
            item != null -> (244 * density).roundToInt() to (132 * density).roundToInt()
            hint != null -> (216 * density).roundToInt() to (72 * density).roundToInt()
            else -> (82 * density).roundToInt() to (66 * density).roundToInt()
        }
        val winX = if (right) (screenW - winW - margin).coerceAtLeast(0) else margin
        val winY = (centerY - winH / 2).coerceIn((36 * density).roundToInt(), (screenH - winH - (36 * density).roundToInt()).coerceAtLeast(0))

        val existing = container
        val lp = params
        if (existing != null && lp != null) {
            if (lp.width != winW || lp.height != winH || lp.x != winX || lp.y != winY) {
                lp.width = winW
                lp.height = winH
                lp.x = winX
                lp.y = winY
                runCatching { wm.updateViewLayout(existing, lp) }
            }
            return
        }

        val root = FrameLayout(this).apply {
            setViewTreeLifecycleOwner(this@ScreenshotWatchService)
            setViewTreeSavedStateRegistryOwner(this@ScreenshotWatchService)
        }
        val view = ComposeView(this).apply {
            setViewTreeLifecycleOwner(this@ScreenshotWatchService)
            setViewTreeSavedStateRegistryOwner(this@ScreenshotWatchService)
            setContent {
                PaAndroidTheme {
                    OverlayContent()
                }
            }
        }
        root.addView(view, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
        attachOrbTouchAndDrag(root)

        val newParams = WindowManager.LayoutParams(
            winW, winH,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            x = winX
            y = winY
            title = "时屿小黑洞"
        }
        try {
            wm.addView(root, newParams)
            container = root
            composeView = view
            params = newParams
        } catch (err: Exception) {
            android.util.Log.w("ShiyuBlackHole", "Failed to attach black hole overlay", err)
            view.disposeComposition()
            stopSelf()
        }
    }

    @Composable
    private fun OverlayContent() {
        val item by activeItem.collectAsState()
        val agitation by dragAgitation.collectAsState()
        val trigger by swallowTrigger.collectAsState()
        val hint by orbHint.collectAsState()
        val right by holeOnRight.collectAsState()
        val status by CaptureConnection.relay.status.collectAsState()
        val pref by preferredMode.collectAsState()

        val swallowAnim = remember { Animatable(0f) }
        LaunchedEffect(trigger) {
            if (trigger == 0) return@LaunchedEffect
            swallowAnim.snapTo(0f)
            swallowAnim.animateTo(1f, tween(760, easing = LinearEasing))
            swallowAnim.snapTo(0f)
            pendingDropAfterSwallow?.let { drop ->
                pendingDropAfterSwallow = null
                dispatchDrop(drop)
            }
        }

        when (val current = item) {
            is ActiveItem.Photo -> {
                val mode = if (status == WanStatus.CONNECTED) pref else ShareMode.LOCAL
                BlackHoleDrop(
                    photo = current.bitmap,
                    mode = mode,
                    close = ::clearActive,
                    submitImage = ::submitImage,
                    transient = true,
                    holeOnRight = right
                )
            }
            is ActiveItem.Text -> {
                val mode = if (status == WanStatus.CONNECTED) {
                    if (pref == ShareMode.IMAGE) ShareMode.OCR else pref
                } else ShareMode.LOCAL
                BlackHoleDrop(
                    text = current.text,
                    mode = mode,
                    close = ::clearActive,
                    submitText = ::submitText,
                    transient = true,
                    holeOnRight = right
                )
            }
            null -> {
                // Idle: PURE small floating black hole — zero card, zero border, zero box.
                Box(Modifier.fillMaxSize()) {
                    if (hint != null) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                            modifier = Modifier.align(if (right) Alignment.CenterEnd else Alignment.CenterStart)
                        ) {
                            if (right) {
                                Text(
                                    hint!!,
                                    color = Color(0xFFEAF2FF),
                                    fontSize = 11.sp,
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(999.dp))
                                        .background(Color(0xC80A1126))
                                        .padding(horizontal = 9.dp, vertical = 5.dp)
                                )
                                BlackHoleOrb(agitation, swallowAnim.value, Modifier.size(76.dp, 62.dp))
                            } else {
                                BlackHoleOrb(agitation, swallowAnim.value, Modifier.size(76.dp, 62.dp))
                                Text(
                                    hint!!,
                                    color = Color(0xFFEAF2FF),
                                    fontSize = 11.sp,
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(999.dp))
                                        .background(Color(0xC80A1126))
                                        .padding(horizontal = 9.dp, vertical = 5.dp)
                                )
                            }
                        }
                    } else {
                        BlackHoleOrb(agitation, swallowAnim.value, Modifier.fillMaxSize())
                    }
                }
            }
        }
    }

    @SuppressLint("ClickableViewAccessibility")
    private fun attachOrbTouchAndDrag(root: FrameLayout) {
        val slop = ViewConfiguration.get(this).scaledTouchSlop.toFloat()
        var downRawX = 0f
        var downRawY = 0f
        var startX = 0
        var startY = 0
        var moved = false
        var longPressed = false
        val longPressTask = Runnable {
            if (!moved && activeItem.value == null) {
                longPressed = true
                openImagePicker()
            }
        }

        root.setOnTouchListener { _, event ->
            // In active drop mode, let Compose handle dragging the thumbnail/text into the black hole.
            if (activeItem.value != null) return@setOnTouchListener false
            val lp = params ?: return@setOnTouchListener false
            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    downRawX = event.rawX
                    downRawY = event.rawY
                    startX = lp.x
                    startY = lp.y
                    moved = false
                    longPressed = false
                    orbHint.value = null
                    mainHandler.postDelayed(longPressTask, 520L)
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = event.rawX - downRawX
                    val dy = event.rawY - downRawY
                    if (!moved && hypot(dx.toDouble(), dy.toDouble()) > slop) {
                        moved = true
                        mainHandler.removeCallbacks(longPressTask)
                    }
                    if (moved) {
                        val (screenW, screenH, _) = screenMetrics()
                        lp.x = (startX + dx.roundToInt()).coerceIn(0, (screenW - lp.width).coerceAtLeast(0))
                        lp.y = (startY + dy.roundToInt()).coerceIn(0, (screenH - lp.height).coerceAtLeast(0))
                        runCatching { wm.updateViewLayout(root, lp) }
                    }
                    true
                }
                MotionEvent.ACTION_UP -> {
                    mainHandler.removeCallbacks(longPressTask)
                    if (!moved && !longPressed) {
                        requestClipboardGrab()
                    } else if (moved) {
                        val (screenW, screenH, density) = screenMetrics()
                        val margin = (4 * density).roundToInt()
                        val centerX = lp.x + lp.width / 2
                        val right = centerX >= screenW / 2
                        holeOnRight.value = right
                        orbCenterY = (lp.y + lp.height / 2).coerceIn((72 * density).roundToInt(), (screenH - (96 * density).roundToInt()).coerceAtLeast(72))
                        lp.x = if (right) (screenW - lp.width - margin).coerceAtLeast(0) else margin
                        lp.y = (orbCenterY - lp.height / 2).coerceIn((36 * density).roundToInt(), (screenH - lp.height - (36 * density).roundToInt()).coerceAtLeast(0))
                        runCatching { wm.updateViewLayout(root, lp) }
                    }
                    true
                }
                MotionEvent.ACTION_CANCEL -> {
                    mainHandler.removeCallbacks(longPressTask)
                    true
                }
                else -> false
            }
        }

        // Native cross-app Android Drag & Drop directly into the small black hole (text OR image!).
        root.setOnDragListener { _, event ->
            when (event.action) {
                DragEvent.ACTION_DRAG_STARTED -> {
                    val desc = event.clipDescription
                    val accepts = desc == null ||
                        desc.hasMimeType("text/*") ||
                        desc.hasMimeType("image/*") ||
                        desc.hasMimeType(ClipDescription.MIMETYPE_TEXT_PLAIN) ||
                        desc.hasMimeType(ClipDescription.MIMETYPE_TEXT_HTML)
                    if (accepts) {
                        dragAgitation.value = 0.45f
                        true
                    } else false
                }
                DragEvent.ACTION_DRAG_ENTERED -> {
                    dragAgitation.value = 1.0f
                    true
                }
                DragEvent.ACTION_DRAG_EXITED -> {
                    dragAgitation.value = 0.45f
                    true
                }
                DragEvent.ACTION_DROP -> {
                    dragAgitation.value = 0f
                    handleSystemDrop(event)
                }
                DragEvent.ACTION_DRAG_ENDED -> {
                    dragAgitation.value = 0f
                    true
                }
                else -> true
            }
        }
    }

    private fun handleSystemDrop(event: DragEvent): Boolean {
        val clip = event.clipData ?: return false
        if (clip.itemCount <= 0) return false
        val item = clip.getItemAt(0)
        val uri: Uri? = item.uri
        if (uri != null && uri.scheme == ContentResolver.SCHEME_CONTENT) {
            val loaded = runCatching { ScreenshotReader.load(contentResolver, uri) }.getOrNull()
            if (loaded != null) {
                pendingDropAfterSwallow = Drop.Image(loaded, effectiveMode(forText = false))
                swallowTrigger.value += 1
                return true
            }
        }
        val text = runCatching { item.coerceToText(this)?.toString()?.trim() }.getOrNull().orEmpty()
        if (text.isNotBlank()) {
            pendingDropAfterSwallow = Drop.Text(text.take(8000), effectiveMode(forText = true))
            swallowTrigger.value += 1
            return true
        }
        return false
    }

    private fun removeOverlay() {
        val root = container ?: return
        container = null
        params = null
        val view = composeView
        composeView = null
        runCatching { wm.removeViewImmediate(root) }
        view?.disposeComposition()
    }

    private fun submitImage(photo: Bitmap, mode: ShareMode) {
        if (!unlocked() || container == null || !ready(this)) {
            clearActive()
            return
        }
        clearActive()
        dispatchDrop(Drop.Image(photo, mode))
    }

    private fun submitText(text: String, mode: ShareMode) {
        val cleaned = text.trim().take(8000)
        if (cleaned.isBlank() || !unlocked() || container == null || !ready(this)) {
            clearActive()
            return
        }
        clearActive()
        dispatchDrop(Drop.Text(cleaned, if (mode == ShareMode.IMAGE) ShareMode.OCR else mode))
    }

    private fun dispatchDrop(shot: Drop) {
        // Only the visible user gesture issues a one-use ticket. External intents
        // cannot trigger OCR or an upload by specifying their own URI/text and mode.
        pending = shot
        val intent = Intent(this, MainActivity::class.java)
            .setAction(DROP)
            .putExtra("ticket", shot.id)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        runCatching { startActivity(intent) }.onFailure { pending = null }
        scope.launch {
            delay(15_000)
            if (pending?.id == shot.id) pending = null
        }
    }

    override fun onDestroy() {
        if (instance === this) instance = null
        active.value = false
        pending = null
        clipboardNonce = null
        mainHandler.removeCallbacksAndMessages(null)
        if (observerRegistered) {
            runCatching { contentResolver.unregisterContentObserver(observer) }
            observerRegistered = false
        }
        runCatching { unregisterReceiver(receiver) }
        scope.cancel()
        removeOverlay()
        lifecycleRegistry.currentState = Lifecycle.State.DESTROYED
        stopForeground(STOP_FOREGROUND_REMOVE)
        super.onDestroy()
    }

    internal sealed class Drop(val mode: ShareMode, val id: String = UUID.randomUUID().toString()) {
        class Image(val bitmap: Bitmap, mode: ShareMode) : Drop(mode)
        class Text(val text: String, mode: ShareMode) : Drop(mode)
    }

    companion object {
        private const val STOP = "com.personalassistant.mobile.STOP_SCREENSHOTS"
        private const val DROP = "com.personalassistant.mobile.ACCEPT_SCREENSHOT"
        internal const val ACTION_PICK_IMAGE = "com.personalassistant.mobile.PICK_BLACK_HOLE_IMAGE"
        private const val CHANNEL = "screen_drop"
        private val active = MutableStateFlow(false)
        val running = active.asStateFlow()
        private var pending: Drop? = null
        private var instance: ScreenshotWatchService? = null
        private var clipboardNonce: String? = null

        internal fun takeDrop(intent: Intent): Drop? {
            if (intent.action != DROP) return null
            return pending?.takeIf { it.id == intent.getStringExtra("ticket") }?.also { pending = null }
        }

        internal fun launchDrop(context: Context, drop: Drop) {
            pending = drop
            val intent = Intent(context, MainActivity::class.java)
                .setAction(DROP)
                .putExtra("ticket", drop.id)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            runCatching { context.startActivity(intent) }.onFailure { pending = null }
        }

        internal fun deliverClipboard(nonce: String?, photo: Bitmap?, text: String?) {
            if (nonce == null || nonce != clipboardNonce) return
            clipboardNonce = null
            instance?.onClipboardResult(photo, text)
        }

        private val name = Regex(
            """^(?:screen[ _-]?(?:shot|capture)|截屏|屏幕截图|屏幕快照|截图)(?:[\d_ .(（-]|$)""",
            RegexOption.IGNORE_CASE
        )
        private val folder = Regex(
            """^(?:screen[ _-]?(?:shots?|captures?)|截屏|屏幕截图|屏幕快照|截图)$""",
            RegexOption.IGNORE_CASE
        )
        internal fun isScreenshot(file: String, album: String): Boolean =
            folder.matches(album) || (name.containsMatchIn(file) &&
                album.lowercase() in setOf("", "pictures", "dcim", "images", "屏幕捕获"))

        val imagePermission: String get() = if (Build.VERSION.SDK_INT >= 33)
            Manifest.permission.READ_MEDIA_IMAGES else Manifest.permission.READ_EXTERNAL_STORAGE

        fun canRead(context: Context) =
            ContextCompat.checkSelfPermission(context, imagePermission) == PackageManager.PERMISSION_GRANTED

        fun canOverlay(context: Context) = Settings.canDrawOverlays(context)

        /** Overlay permission enables the floating black hole; photo permission adds automatic screenshot detection. */
        fun ready(context: Context) = canOverlay(context)

        fun stop(context: Context) {
            pending = null
            clipboardNonce = null
            context.stopService(Intent(context, ScreenshotWatchService::class.java))
        }
    }
}
