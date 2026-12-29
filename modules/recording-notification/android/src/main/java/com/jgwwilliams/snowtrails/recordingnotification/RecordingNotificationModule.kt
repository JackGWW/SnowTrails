package com.jgwwilliams.snowtrails.recordingnotification

import android.app.Notification
import android.app.Notification.Metric
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.os.Build
import android.service.notification.StatusBarNotification
import androidx.annotation.RequiresApi
import androidx.core.app.NotificationCompat
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.time.Instant
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

class HikeCard : Record {
  @Field val isRecording: Boolean = false
  @Field val status: String = ""
  @Field val distance: String = ""
  @Field val climb: String = ""
  @Field val time: String = ""
  @Field val countsFrom: Double = 0.0
  @Field val color: String = "#000000"
}

/**
 * Puts the hike's figures in the notification that Android requires while expo-location records.
 * expo-location can only change its text with the app on screen, so this posts another one under the
 * same id, which replaces it. The service still owns it, and takes it away when it stops.
 *
 * A paused recording has no service, so it gets a notification of its own.
 */
class RecordingNotificationModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()
  private val manager: NotificationManager
    get() = context.getSystemService(NotificationManager::class.java)

  /** Before Android 8, expo-location records without a notification. */
  private val hasChannels = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O

  /** Until the service's notification has been seen. */
  private var isServiceNew = true
  private var waiting: Job? = null
  private var pausedContent: String? = null

  override fun definition() = ModuleDefinition {
    Name("RecordingNotification")

    AsyncFunction("show") { card: HikeCard, taskName: String ->
      if (!hasChannels) return@AsyncFunction
      synchronized(this@RecordingNotificationModule) {
        waiting?.cancel()
        if (card.isRecording) showRecording(card, taskName) else showPaused(card, taskName)
      }
    }

    AsyncFunction("hide") { taskName: String ->
      if (!hasChannels) return@AsyncFunction
      synchronized(this@RecordingNotificationModule) {
        waiting?.cancel()
        isServiceNew = true
        pausedContent = null
        cancelOwn(taskName)
      }
    }
  }

  /** Waits in the background, so that pausing or finishing doesn't have to wait as well. */
  private fun showRecording(card: HikeCard, taskName: String) {
    pausedContent = null
    manager.cancel(PAUSED_ID)
    if (post(card, taskName) || !isServiceNew || !manager.areNotificationsEnabled()) return
    waiting = appContext.backgroundCoroutineScope.launch {
      repeat(SERVICE_WAIT_SECONDS) {
        delay(1000)
        synchronized(this@RecordingNotificationModule) {
          if (!isActive || post(card, taskName)) return@launch
        }
      }
      isServiceNew = false
    }
  }

  /** Returns false if there is nothing to replace: it isn't there yet, or they swiped it away. */
  private fun post(card: HikeCard, taskName: String): Boolean {
    val service = findServiceNotification(taskName) ?: return false
    isServiceNew = false
    manager.notify(service.id, build(card))
    return true
  }

  private fun showPaused(card: HikeCard, taskName: String) {
    isServiceNew = true
    cancelOwn(taskName, except = PAUSED_ID)
    val content = "${card.status} ${card.distance} ${card.climb} ${card.time}"
    // They have swiped it away.
    if (content == pausedContent && active(taskName).none { it.id == PAUSED_ID }) return
    manager.notify(PAUSED_ID, build(card))
    if (manager.areNotificationsEnabled()) pausedContent = content
  }

  /**
   * Includes an update that was posted just as the service stopped, which nothing else would remove.
   */
  private fun cancelOwn(taskName: String, except: Int? = null) {
    active(taskName).filter { !it.isFromService && it.id != except }.forEach { manager.cancel(it.id) }
  }

  private fun findServiceNotification(taskName: String) = active(taskName).find { it.isFromService }

  /** In our channel, or still in the one that expo-location names after the task. */
  private fun active(taskName: String): List<StatusBarNotification> =
    manager.activeNotifications.filter {
      val channel = it.notification.channelId ?: return@filter false
      channel == CHANNEL_ID || channel.endsWith(":$taskName")
    }

  private val StatusBarNotification.isFromService: Boolean
    get() = notification.flags and Notification.FLAG_FOREGROUND_SERVICE != 0

  /**
   * expo-location's channel has a low importance, and Android leaves those off the lock screen unless
   * asked to show silent notifications. An app can't raise the importance of an existing channel.
   */
  private fun createChannel() {
    val channel = NotificationChannel(CHANNEL_ID, "Recording", NotificationManager.IMPORTANCE_DEFAULT)
    channel.setSound(null, null)
    channel.enableVibration(false)
    channel.setShowBadge(false)
    manager.createNotificationChannel(channel)
  }

  /**
   * Android only makes it a Live Update, at the top of the lock screen and in the status bar, with a
   * standard layout, a title and no coloured background.
   */
  private fun build(card: HikeCard): Notification {
    createChannel()
    val figures = "${card.distance} km · ${card.climb} m climb"
    val notification = NotificationCompat.Builder(context, CHANNEL_ID)
      .setSmallIcon(findIcon())
      .setColor(Color.parseColor(card.color))
      .setContentTitle(figures)
      .setContentText(if (card.isRecording) card.status else "${card.status} · ${card.time}")
      .setShowWhen(card.isRecording)
      .setUsesChronometer(card.isRecording)
      .setWhen(card.countsFrom.toLong())
      .setShortCriticalText("${card.distance} km")
      .setRequestPromotedOngoing(true)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setCategory(NotificationCompat.CATEGORY_WORKOUT)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setContentIntent(openApp())
      .build()
    return if (Build.VERSION.SDK_INT >= 37) withMetrics(notification, card) else notification
  }

  /** The three figures side by side, as in the app. */
  @RequiresApi(37)
  private fun withMetrics(notification: Notification, card: HikeCard): Notification {
    val time = if (card.isRecording) {
      Metric.TimeDifference.forStopwatch(
        Instant.ofEpochMilli(card.countsFrom.toLong()),
        Metric.TimeDifference.FORMAT_CHRONOMETER
      )
    } else {
      Metric.FixedText(card.time)
    }
    return Notification.Builder.recoverBuilder(context, notification)
      .setContentTitle(card.status)
      .setContentText(null)
      // Otherwise the time is there twice.
      .setShowWhen(false)
      .setUsesChronometer(false)
      .setStyle(
        Notification.MetricStyle()
          .addMetric(Metric(Metric.FixedText(card.distance, "km"), "Distance"))
          .addMetric(Metric(time, "Time"))
          .addMetric(Metric(Metric.FixedText(card.climb, "m"), "Climb"))
      )
      .build()
  }

  private fun openApp(): PendingIntent? {
    val intent = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return null
    intent.flags = Intent.FLAG_ACTIVITY_SINGLE_TOP
    return PendingIntent.getActivity(
      context,
      PAUSED_ID,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
  }

  /** The one set for expo-notifications in app.json. */
  private fun findIcon(): Int =
    context.resources.getIdentifier("notification_icon", "drawable", context.packageName)
      .takeIf { it != 0 } ?: context.applicationInfo.icon

  private companion object {
    const val PAUSED_ID = 1
    const val CHANNEL_ID = "recording-card"

    /** From Android 12 on, a service's notification can take 10 seconds to show. */
    const val SERVICE_WAIT_SECONDS = 12
  }
}
