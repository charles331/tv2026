package io.tv2026.android.core.download

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn

/** Current default network, reduced to what the download rules need. */
class NetworkMonitor(context: Context, wifiOnly: StateFlow<Boolean>, scope: CoroutineScope) {
    data class Net(val connected: Boolean, val unmetered: Boolean)

    private val cm = context.getSystemService(ConnectivityManager::class.java)
    private val net = MutableStateFlow(read(cm.getNetworkCapabilities(cm.activeNetwork)))

    init {
        cm.registerDefaultNetworkCallback(object : ConnectivityManager.NetworkCallback() {
            override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) {
                net.value = read(caps)
            }
            override fun onLost(network: Network) {
                net.value = Net(connected = false, unmetered = false)
            }
        })
    }

    /** Downloads may run: connected, and unmetered when "Wi-Fi only" is on. */
    val downloadsAllowed: StateFlow<Boolean> =
        combine(net, wifiOnly) { n, wifi -> n.connected && (!wifi || n.unmetered) }
            .stateIn(scope, SharingStarted.Eagerly, false)

    val network: StateFlow<Net> get() = net

    private fun read(caps: NetworkCapabilities?): Net = Net(
        connected = caps?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true,
        unmetered = caps?.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED) == true,
    )
}
