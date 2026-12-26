package io.tv2026.android.ui.common

import androidx.compose.animation.core.animateDpAsState
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import io.tv2026.android.R
import io.tv2026.android.ui.theme.ZappColors

/** Where a TV page starts, right of the closed menu. The open menu covers the page, which doesn't move. */
val TV_CONTENT_START = 88.dp

/**
 * TV menu, as in the Samsung / LG app (`tizen-app`, half its pixels): icons only, opening
 * with the names while the remote is in it.
 */
@Composable
fun TvRail(modifier: Modifier, content: @Composable (open: Boolean) -> Unit) {
    var open by remember { mutableStateOf(false) }
    val width by animateDpAsState(if (open) 210.dp else TV_CONTENT_START, label = "rail")
    Column(
        Modifier.width(width).fillMaxHeight()
            // Opaque behind the names, fading at the edge: the page's text must not show through.
            .background(if (open) Brush.horizontalGradient(0f to ZappColors.Ink, 0.9f to ZappColors.Ink, 1f to Color.Transparent) else SolidColor(Color.Transparent))
            .then(modifier).onFocusChanged { open = it.hasFocus }
            .verticalScroll(rememberScrollState()).padding(start = 23.dp, top = 24.dp, bottom = 16.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Row(Modifier.height(44.dp).padding(start = 3.dp, bottom = 12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(11.dp)) {
            Image(painterResource(R.drawable.zapp_logo), "Zapp", Modifier.size(32.dp))
            if (open) Text("Zapp", style = MaterialTheme.typography.titleMedium, maxLines = 1, softWrap = false)
        }
        content(open)
    }
}

@Composable
fun TvRailItem(icon: ImageVector, label: String, selected: Boolean, open: Boolean, modifier: Modifier, onClick: () -> Unit) {
    val shape = RoundedCornerShape(11.dp)
    Row(
        modifier.tvFocus(shape, zoom = 1f, inside = true)
            .height(40.dp).width(if (open) 164.dp else 40.dp).clip(shape)
            .background(if (selected) ZappColors.Coral.copy(alpha = 0.16f) else Color.Transparent)
            .selectable(selected, role = Role.Tab, onClick = onClick).padding(start = 10.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Icon(icon, if (open) null else label, Modifier.size(20.dp), tint = if (selected) ZappColors.Coral else ZappColors.Muted)
        if (open) Text(label, style = MaterialTheme.typography.labelLarge, maxLines = 1, softWrap = false, color = if (selected) ZappColors.Chalk else ZappColors.Muted)
    }
}

/** TV: the name of the section, left of its search field and buttons. */
@Composable
fun TvTitle(text: String, modifier: Modifier = Modifier) =
    Text(text, modifier.padding(start = 12.dp, end = 20.dp), style = MaterialTheme.typography.headlineSmall, maxLines = 1, softWrap = false)
