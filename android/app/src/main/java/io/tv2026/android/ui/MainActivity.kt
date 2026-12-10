package io.tv2026.android.ui

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.LiveTv
import androidx.compose.material.icons.filled.Movie
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.VideoLibrary
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavDestination.Companion.hierarchy
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import io.tv2026.android.core.db.CatalogKind
import io.tv2026.android.ui.catalog.CatalogScreen
import io.tv2026.android.ui.catalog.MovieDetailScreen
import io.tv2026.android.ui.catalog.SeriesDetailScreen
import io.tv2026.android.ui.common.appContainer
import io.tv2026.android.ui.live.LiveScreen
import io.tv2026.android.ui.settings.SettingsScreen
import io.tv2026.android.ui.theme.Tv2026Theme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent { Tv2026Theme { AppRoot() } }
    }
}

private enum class Tab(val route: String, val label: String, val icon: ImageVector) {
    MOVIES("movies", "Films", Icons.Default.Movie),
    SERIES("series", "Séries", Icons.Default.VideoLibrary),
    LIVE("live", "Direct", Icons.Default.LiveTv),
    SETTINGS("settings", "Réglages", Icons.Default.Settings),
}

@Composable
private fun AppRoot() {
    val nav = rememberNavController()
    val creds by appContainer().catalog.credentials.collectAsStateWithLifecycle()
    val start = remember0(if (creds.configured) Tab.MOVIES.route else Tab.SETTINGS.route)
    val backStack by nav.currentBackStackEntryAsState()
    val dest = backStack?.destination
    val onTab = Tab.entries.any { t -> dest?.hierarchy?.any { it.route == t.route } == true }

    Scaffold(
        bottomBar = {
            if (onTab) {
                NavigationBar {
                    Tab.entries.forEach { tab ->
                        NavigationBarItem(
                            selected = dest?.hierarchy?.any { it.route == tab.route } == true,
                            onClick = {
                                nav.navigate(tab.route) {
                                    popUpTo(nav.graph.findStartDestination().id) { saveState = true }
                                    launchSingleTop = true
                                    restoreState = true
                                }
                            },
                            icon = { Icon(tab.icon, null) },
                            label = { Text(tab.label) },
                        )
                    }
                }
            }
        },
    ) { padding ->
        NavHost(nav, startDestination = start, modifier = Modifier.padding(padding)) {
            composable(Tab.MOVIES.route) { CatalogScreen(CatalogKind.VOD) { id -> nav.navigate("movie/$id") } }
            composable(Tab.SERIES.route) { CatalogScreen(CatalogKind.SERIES) { id -> nav.navigate("show/$id") } }
            composable(Tab.LIVE.route) { LiveScreen() }
            composable(Tab.SETTINGS.route) { SettingsScreen() }
            composable("movie/{id}", listOf(navArgument("id") { type = NavType.LongType })) {
                MovieDetailScreen(it.arguments!!.getLong("id")) { nav.popBackStack() }
            }
            composable("show/{id}", listOf(navArgument("id") { type = NavType.LongType })) {
                SeriesDetailScreen(it.arguments!!.getLong("id")) { nav.popBackStack() }
            }
        }
    }
}

/** The start destination is decided once, on first composition. */
@Composable
private fun remember0(value: String): String = androidx.compose.runtime.remember { value }
