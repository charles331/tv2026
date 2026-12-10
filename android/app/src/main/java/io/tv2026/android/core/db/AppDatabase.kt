package io.tv2026.android.core.db

import android.content.Context
import androidx.room.AutoMigration
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase

/**
 * Local catalogue cache — Room counterpart of the desktop SQLite store
 * (`src/main/store/schema.ts`). Schema changes: bump [version] and ADD a
 * Migration; never edit one that has shipped (same rule as desktop).
 */
@Database(
    entities = [
        CategoryEntity::class, VodStreamEntity::class, SeriesEntity::class, LiveStreamEntity::class,
        ProgressEntity::class,
    ],
    version = 2,
    exportSchema = true,
    autoMigrations = [AutoMigration(from = 1, to = 2)],
)
abstract class AppDatabase : RoomDatabase() {
    abstract fun catalogDao(): CatalogDao
    abstract fun progressDao(): ProgressDao

    companion object {
        fun build(context: Context): AppDatabase =
            Room.databaseBuilder(context, AppDatabase::class.java, "tv2026.db").build()
    }
}
