package io.tv2026.android.ui.common

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.tv2026.android.R
import io.tv2026.android.ui.theme.ZappColors

/** Phone: the logo, Réglages, and every section always in sight. */
@Composable
fun ZappTopBar(sections: List<String>, selected: Int, settingsOpen: Boolean, onSettings: () -> Unit, onSelect: (Int) -> Unit) {
    Column {
        Row(
            Modifier.fillMaxWidth().height(56.dp).padding(start = 16.dp, end = 8.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Image(painterResource(R.drawable.zapp_logo), null, Modifier.size(32.dp))
            Text("Zapp", Modifier.weight(1f), style = MaterialTheme.typography.headlineSmall)
            IconButton(onSettings) {
                Icon(Icons.Default.Settings, "Réglages", tint = if (settingsOpen) MaterialTheme.colorScheme.primary else ZappColors.Soft)
            }
        }
        // Spread over the width; with a very large font they scroll rather than being cut.
        BoxWithConstraints(Modifier.fillMaxWidth()) {
            Row(
                Modifier.horizontalScroll(rememberScrollState()).widthIn(min = maxWidth).padding(horizontal = 11.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                sections.forEachIndexed { i, name ->
                    val on = i == selected
                    Box(
                        Modifier.heightIn(min = 48.dp).clip(RoundedCornerShape(10.dp))
                            .selectable(on, role = Role.Tab) { onSelect(i) }.padding(horizontal = 5.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(name, style = MaterialTheme.typography.labelLarge, maxLines = 1,
                            color = if (on) ZappColors.Chalk else ZappColors.Muted)
                        // As wide as the name.
                        if (on) Box(Modifier.matchParentSize().padding(bottom = 6.dp), contentAlignment = Alignment.BottomCenter) {
                            Box(Modifier.fillMaxWidth().height(3.dp).background(MaterialTheme.colorScheme.primary, Pill))
                        }
                    }
                }
            }
        }
    }
}

/** Phone: what the thumb reaches, at the bottom of a page. */
@Composable
fun Dock(content: @Composable RowScope.() -> Unit) {
    Surface(color = ZappColors.Raised, shape = RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp)) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically, content = content,
        )
    }
}

/** Looks like a search field, opens the search page. */
@Composable
fun SearchDock(onOpen: () -> Unit) = Dock {
    Row(
        Modifier.weight(1f).heightIn(min = 52.dp).clip(Pill).background(ZappColors.Overlay)
            .clickable(role = Role.Button, onClick = onOpen).padding(horizontal = 18.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Icon(Icons.Default.Search, null, tint = ZappColors.Soft)
        Text("Film, série, chaîne…", style = MaterialTheme.typography.bodyLarge, color = ZappColors.Soft)
    }
}

/** Phone, on a detail page: the one big button. */
@Composable
fun PlayDock(label: String, onPlay: () -> Unit) = Dock {
    Button(onPlay, Modifier.weight(1f).heightIn(min = 54.dp), shape = RoundedCornerShape(12.dp)) {
        Icon(Icons.Default.PlayArrow, null)
        Text(label, Modifier.padding(start = 8.dp), maxLines = 1, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.titleSmall)
    }
}
