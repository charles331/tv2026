package io.tv2026.android

import android.content.Context
import io.tv2026.android.core.connection.ConnectionLock
import io.tv2026.android.core.data.CatalogRepository
import io.tv2026.android.core.data.RoomProgressStore
import io.tv2026.android.core.db.AppDatabase
import io.tv2026.android.core.security.CredentialStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob

/**
 * Manual dependency container (kept deliberately small; can move to Hilt once
 * the module graph grows). One instance per process, owned by [Tv2026App].
 */
class AppContainer(context: Context) {
    /** Process-wide scope for work that must outlive a screen (e.g. final progress save). */
    val appScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    val database: AppDatabase = AppDatabase.build(context)
    val credentialStore = CredentialStore(context)
    /** THE single-connection lock: shared by the player and (phase 4) the download engine. */
    val connectionLock = ConnectionLock()
    val catalog = CatalogRepository(database.catalogDao(), credentialStore)
    val progress = RoomProgressStore(database.progressDao())
}
