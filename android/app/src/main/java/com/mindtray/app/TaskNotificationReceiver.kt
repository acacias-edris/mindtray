package com.mindtray.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationManagerCompat

class TaskNotificationReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        val taskId = intent.getStringExtra(MindTrayNativePlugin.EXTRA_TASK_ID)?.trim()
        if (taskId.isNullOrEmpty()) {
            return
        }

        val manager = NotificationManagerCompat.from(context)

        when (intent.action) {
            MindTrayNativePlugin.ACTION_DONE -> {
                manager.cancel(MindTrayNativePlugin.NOTIFICATION_ID)
                MindTrayNativePlugin.dispatchNotificationAction(
                    action = "done",
                    taskId = taskId,
                )
            }

            MindTrayNativePlugin.ACTION_SNOOZE_15M -> {
                manager.cancel(MindTrayNativePlugin.NOTIFICATION_ID)
                MindTrayNativePlugin.dispatchNotificationAction(
                    action = "snooze_15m",
                    taskId = taskId,
                    snoozeMinutes = 15,
                )
            }

            MindTrayNativePlugin.ACTION_DISMISSED -> {
                MindTrayNativePlugin.dispatchNotificationAction(
                    action = "dismissed",
                    taskId = taskId,
                )
            }
        }
    }
}
