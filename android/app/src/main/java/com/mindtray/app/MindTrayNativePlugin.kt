package com.mindtray.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ContentUris
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.provider.CalendarContract
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import java.lang.ref.WeakReference

@CapacitorPlugin(
    name = "MindTrayNative",
    permissions = [
        Permission(strings = [Manifest.permission.READ_CALENDAR], alias = MindTrayNativePlugin.ALIAS_CALENDAR),
        Permission(strings = [Manifest.permission.POST_NOTIFICATIONS], alias = MindTrayNativePlugin.ALIAS_NOTIFICATIONS),
    ],
)
class MindTrayNativePlugin : Plugin() {

    companion object {
        const val ALIAS_CALENDAR = "calendar"
        const val ALIAS_NOTIFICATIONS = "notifications"
        const val CHANNEL_ID = "mindtray_focus_anchor"
        const val NOTIFICATION_ID = 4102

        const val ACTION_DONE = "com.mindtray.app.ACTION_TASK_DONE"
        const val ACTION_SNOOZE_15M = "com.mindtray.app.ACTION_TASK_SNOOZE_15M"
        const val ACTION_DISMISSED = "com.mindtray.app.ACTION_TASK_DISMISSED"

        const val EXTRA_TASK_ID = "extra_task_id"
        const val EVENT_NOTIFICATION_ACTION = "taskNotificationAction"

        private const val MS_PER_DAY = 86_400_000L
        private const val SNOOZE_MINUTES = 15

        private const val REQUEST_CODE_OPEN = 4100
        private const val REQUEST_CODE_DONE = 4101
        private const val REQUEST_CODE_SNOOZE = 4103
        private const val REQUEST_CODE_DISMISS = 4104

        @Volatile
        private var instanceRef: WeakReference<MindTrayNativePlugin>? = null

        @Volatile
        private var currentPinnedTaskId: String? = null

        @Volatile
        private var pendingActionPayload: JSObject? = null

        fun dispatchNotificationAction(
            action: String,
            taskId: String,
            snoozeMinutes: Int? = null,
        ) {
            if (currentPinnedTaskId == taskId || action != "snooze_15m") {
                currentPinnedTaskId = null
            }

            val payload = JSObject().apply {
                put("action", action)
                put("taskId", taskId)
                if (snoozeMinutes != null) {
                    put("snoozeMinutes", snoozeMinutes)
                }
                put("timestamp", System.currentTimeMillis())
            }

            val plugin = instanceRef?.get()
            if (plugin != null) {
                plugin.emitNotificationAction(payload)
            } else {
                pendingActionPayload = payload
            }
        }
    }

    override fun load() {
        super.load()
        instanceRef = WeakReference(this)
        ensureNotificationChannel(context)

        val queued = pendingActionPayload
        if (queued != null) {
            pendingActionPayload = null
            emitNotificationAction(queued)
        }
    }

    override fun handleOnDestroy() {
        if (instanceRef?.get() === this) {
            instanceRef = null
        }
        super.handleOnDestroy()
    }

    private fun emitNotificationAction(payload: JSObject) {
        bridge?.executeOnMainThread {
            notifyListeners(EVENT_NOTIFICATION_ACTION, payload, true)
        } ?: notifyListeners(EVENT_NOTIFICATION_ACTION, payload, true)
    }

    @PluginMethod
    fun getUpcomingEvents(call: PluginCall) {
        if (!hasCalendarPermission()) {
            requestPermissionForAlias(ALIAS_CALENDAR, call, "calendarPermissionCallback")
            return
        }
        queryAndResolveEvents(call)
    }

    @PermissionCallback
    private fun calendarPermissionCallback(call: PluginCall) {
        if (!hasCalendarPermission()) {
            call.reject("READ_CALENDAR permission denied.")
            return
        }
        queryAndResolveEvents(call)
    }

    @PluginMethod
    fun pinOngoingTask(call: PluginCall) {
        val taskId = call.getString("taskId")?.trim()
        val title = call.getString("title")?.trim()
        if (taskId.isNullOrEmpty() || title.isNullOrEmpty()) {
            call.reject("taskId and title are required to pin an ongoing task.")
            return
        }

        if (!hasNotificationPermission()) {
            requestPermissionForAlias(ALIAS_NOTIFICATIONS, call, "notificationPermissionCallback")
            return
        }
        postOngoingNotification(call, taskId, title, call.getString("subtitle")?.trim())
    }

    @PermissionCallback
    private fun notificationPermissionCallback(call: PluginCall) {
        if (!hasNotificationPermission()) {
            call.reject("POST_NOTIFICATIONS permission denied.")
            return
        }
        val taskId = call.getString("taskId")?.trim()
        val title = call.getString("title")?.trim()
        if (taskId.isNullOrEmpty() || title.isNullOrEmpty()) {
            call.reject("taskId and title are required to pin an ongoing task.")
            return
        }
        postOngoingNotification(call, taskId, title, call.getString("subtitle")?.trim())
    }

    @PluginMethod
    fun clearOngoingTask(call: PluginCall) {
        currentPinnedTaskId = null
        NotificationManagerCompat.from(context).cancel(NOTIFICATION_ID)
        val result = JSObject().apply {
            put("cleared", true)
        }
        call.resolve(result)
    }

    private fun hasCalendarPermission(): Boolean {
        val direct = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.READ_CALENDAR,
        ) == PackageManager.PERMISSION_GRANTED
        return direct || getPermissionState(ALIAS_CALENDAR) == PermissionState.GRANTED
    }

    private fun hasNotificationPermission(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            return true
        }
        val direct = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.POST_NOTIFICATIONS,
        ) == PackageManager.PERMISSION_GRANTED
        return direct || getPermissionState(ALIAS_NOTIFICATIONS) == PermissionState.GRANTED
    }

    private fun ensureNotificationChannel(ctx: Context) {
        val manager = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
            ?: return
        val existing = manager.getNotificationChannel(CHANNEL_ID)
        if (existing != null) return

        val channel = NotificationChannel(
            CHANNEL_ID,
            "Pinned Focus Anchor",
            NotificationManager.IMPORTANCE_LOW,
        ).apply {
            description = "Shows your single pinned focus task with Done and Snooze 15m actions."
            setShowBadge(false)
            enableVibration(false)
            setSound(null, null)
        }
        manager.createNotificationChannel(channel)
    }

    @SuppressLint("MissingPermission")
    private fun postOngoingNotification(
        call: PluginCall,
        taskId: String,
        title: String,
        subtitle: String?,
    ) {
        ensureNotificationChannel(context)
        val manager = NotificationManagerCompat.from(context)
        if (!manager.areNotificationsEnabled()) {
            call.reject("Notifications are disabled in system settings.")
            return
        }

        val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE

        val openIntent = Intent(context, MainActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            putExtra(EXTRA_TASK_ID, taskId)
        }
        val openPendingIntent = PendingIntent.getActivity(
            context,
            REQUEST_CODE_OPEN,
            openIntent,
            flags,
        )

        val doneIntent = Intent(context, TaskNotificationReceiver::class.java).apply {
            action = ACTION_DONE
            putExtra(EXTRA_TASK_ID, taskId)
        }
        val donePendingIntent = PendingIntent.getBroadcast(
            context,
            REQUEST_CODE_DONE,
            doneIntent,
            flags,
        )

        val snoozeIntent = Intent(context, TaskNotificationReceiver::class.java).apply {
            action = ACTION_SNOOZE_15M
            putExtra(EXTRA_TASK_ID, taskId)
        }
        val snoozePendingIntent = PendingIntent.getBroadcast(
            context,
            REQUEST_CODE_SNOOZE,
            snoozeIntent,
            flags,
        )

        // Android 14+ allows users to swipe away ongoing notifications unless exempted;
        // deleteIntent ensures our state resets cleanly so re-pinning never gets stuck.
        val dismissIntent = Intent(context, TaskNotificationReceiver::class.java).apply {
            action = ACTION_DISMISSED
            putExtra(EXTRA_TASK_ID, taskId)
        }
        val dismissPendingIntent = PendingIntent.getBroadcast(
            context,
            REQUEST_CODE_DISMISS,
            dismissIntent,
            flags,
        )

        val bodyText = if (!subtitle.isNullOrEmpty()) subtitle else "Focus Anchor"
        val notification = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_mindtray)
            .setContentTitle(title)
            .setContentText(bodyText)
            .setContentIntent(openPendingIntent)
            .setDeleteIntent(dismissPendingIntent)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setAutoCancel(false)
            .setCategory(NotificationCompat.CATEGORY_STATUS)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .addAction(0, "Done", donePendingIntent)
            .addAction(0, "Snooze ${SNOOZE_MINUTES}m", snoozePendingIntent)
            .build()

        try {
            manager.notify(NOTIFICATION_ID, notification)
            currentPinnedTaskId = taskId

            val result = JSObject().apply {
                put("pinned", true)
                put("taskId", taskId)
                put("notificationId", NOTIFICATION_ID)
            }
            call.resolve(result)
        } catch (ex: SecurityException) {
            call.reject("Notification permission is required.", ex)
        }
    }

    private fun queryAndResolveEvents(call: PluginCall) {
        val rawDays = call.getInt("days", 14) ?: 14
        val days = rawDays.coerceIn(1, 90)
        val nowMs = System.currentTimeMillis()
        val endMs = nowMs + days * MS_PER_DAY

        val builder = CalendarContract.Instances.CONTENT_URI.buildUpon()
        ContentUris.appendId(builder, nowMs)
        ContentUris.appendId(builder, endMs)

        val projection = arrayOf(
            CalendarContract.Instances.EVENT_ID,
            CalendarContract.Instances.TITLE,
            CalendarContract.Instances.BEGIN,
            CalendarContract.Instances.END,
            CalendarContract.Instances.EVENT_LOCATION,
            CalendarContract.Instances.ALL_DAY,
            CalendarContract.Instances.AVAILABILITY,
            CalendarContract.Instances.SELF_ATTENDEE_STATUS,
            CalendarContract.Instances.STATUS,
        )

        val events = JSArray()
        val seenKeys = HashSet<String>()

        try {
            context.contentResolver.query(
                builder.build(),
                projection,
                null,
                null,
                "${CalendarContract.Instances.BEGIN} ASC",
            )?.use { cursor ->
                val idIdx = cursor.getColumnIndex(CalendarContract.Instances.EVENT_ID)
                val titleIdx = cursor.getColumnIndex(CalendarContract.Instances.TITLE)
                val beginIdx = cursor.getColumnIndex(CalendarContract.Instances.BEGIN)
                val endIdx = cursor.getColumnIndex(CalendarContract.Instances.END)
                val locationIdx = cursor.getColumnIndex(CalendarContract.Instances.EVENT_LOCATION)
                val allDayIdx = cursor.getColumnIndex(CalendarContract.Instances.ALL_DAY)
                val availabilityIdx = cursor.getColumnIndex(CalendarContract.Instances.AVAILABILITY)
                val attendeeIdx = cursor.getColumnIndex(CalendarContract.Instances.SELF_ATTENDEE_STATUS)
                val statusIdx = cursor.getColumnIndex(CalendarContract.Instances.STATUS)

                while (cursor.moveToNext()) {
                    val status = if (statusIdx >= 0 && !cursor.isNull(statusIdx)) {
                        cursor.getInt(statusIdx)
                    } else {
                        CalendarContract.Events.STATUS_CONFIRMED
                    }
                    if (status == CalendarContract.Events.STATUS_CANCELED) {
                        continue
                    }

                    val attendeeStatus = if (attendeeIdx >= 0 && !cursor.isNull(attendeeIdx)) {
                        cursor.getInt(attendeeIdx)
                    } else {
                        CalendarContract.Attendees.ATTENDEE_STATUS_NONE
                    }
                    if (attendeeStatus == CalendarContract.Attendees.ATTENDEE_STATUS_DECLINED) {
                        continue
                    }

                    val allDay = if (allDayIdx >= 0 && !cursor.isNull(allDayIdx)) {
                        cursor.getInt(allDayIdx) == 1
                    } else {
                        false
                    }
                    val availability = if (availabilityIdx >= 0 && !cursor.isNull(availabilityIdx)) {
                        cursor.getInt(availabilityIdx)
                    } else {
                        CalendarContract.Events.AVAILABILITY_BUSY
                    }
                    if (allDay && availability == CalendarContract.Events.AVAILABILITY_FREE) {
                        continue
                    }

                    val eventId = if (idIdx >= 0 && !cursor.isNull(idIdx)) {
                        cursor.getLong(idIdx)
                    } else {
                        continue
                    }
                    val begin = if (beginIdx >= 0 && !cursor.isNull(beginIdx)) {
                        cursor.getLong(beginIdx)
                    } else {
                        continue
                    }
                    val title = if (titleIdx >= 0 && !cursor.isNull(titleIdx)) {
                        cursor.getString(titleIdx)?.trim()
                    } else {
                        null
                    }
                    if (title.isNullOrEmpty()) {
                        continue
                    }

                    val dedupeKey = "$eventId:$begin"
                    if (!seenKeys.add(dedupeKey)) {
                        continue
                    }

                    val item = JSObject().apply {
                        put("id", "native-$eventId-$begin")
                        put("title", title)
                        put("startAt", begin)
                        if (endIdx >= 0 && !cursor.isNull(endIdx)) {
                            val end = cursor.getLong(endIdx)
                            if (end > begin) {
                                put("endAt", end)
                            }
                        }
                        if (locationIdx >= 0 && !cursor.isNull(locationIdx)) {
                            val location = cursor.getString(locationIdx)?.trim()
                            if (!location.isNullOrEmpty()) {
                                put("location", location)
                            }
                        }
                        put("source", "native")
                        put("externalId", eventId.toString())
                        put("checklist", JSArray())
                        put("createdAt", nowMs)
                        put("updatedAt", nowMs)
                    }
                    events.put(item)
                }
            }

            val result = JSObject().apply {
                put("events", events)
            }
            call.resolve(result)
        } catch (ex: SecurityException) {
            call.reject("READ_CALENDAR permission is required.", ex)
        } catch (ex: Exception) {
            call.reject("Failed to query phone calendars.", ex)
        }
    }
}
