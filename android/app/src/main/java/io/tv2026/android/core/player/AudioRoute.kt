package io.tv2026.android.core.player

import android.content.Context
import android.media.AudioDeviceInfo
import android.media.AudioManager

/**
 * Whether media sound goes to a Bluetooth device. Android sends media to a connected
 * Bluetooth speaker / sound bar / headset rather than the TV or the phone speaker.
 */
fun isBluetoothOutput(context: Context): Boolean {
    val am = context.getSystemService(AudioManager::class.java) ?: return false
    val bt = buildSet {
        add(AudioDeviceInfo.TYPE_BLUETOOTH_A2DP)
        if (android.os.Build.VERSION.SDK_INT >= 28) add(AudioDeviceInfo.TYPE_HEARING_AID)
        if (android.os.Build.VERSION.SDK_INT >= 31) { add(AudioDeviceInfo.TYPE_BLE_HEADSET); add(AudioDeviceInfo.TYPE_BLE_SPEAKER) }
        if (android.os.Build.VERSION.SDK_INT >= 33) add(AudioDeviceInfo.TYPE_BLE_BROADCAST)
    }
    return am.getDevices(AudioManager.GET_DEVICES_OUTPUTS).any { it.type in bt }
}
