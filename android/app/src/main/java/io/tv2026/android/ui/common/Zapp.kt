package io.tv2026.android.ui.common

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import io.tv2026.android.ui.theme.ZappColors

/** Fully rounded: chips, round buttons, search fields. */
val Pill = RoundedCornerShape(50)

/** How far into a title or a programme: a thin coral bar. */
@Composable
fun ZappProgress(progress: Float, modifier: Modifier = Modifier) {
    val p = progress.coerceIn(0f, 1f)
    Box(
        modifier.height(4.dp).clip(Pill).background(ZappColors.Line)
            .semantics { progressBarRangeInfo = ProgressBarRangeInfo(p, 0f..1f) },
    ) {
        Box(Modifier.fillMaxWidth(p).fillMaxHeight().background(MaterialTheme.colorScheme.primary))
    }
}

/** A choice among a few: chalk when selected. [modifier] goes before the remote's outline. */
@Composable
fun ZappChip(
    selected: Boolean, onClick: () -> Unit, label: String, modifier: Modifier = Modifier,
    leadingIcon: (@Composable () -> Unit)? = null,
) = FilterChip(
    selected, onClick, { Text(label, maxLines = 1) },
    modifier = modifier.tvFocus(Pill, 1.05f),
    leadingIcon = leadingIcon,
    shape = Pill,
    // TV: as in the Samsung / LG app, a coral tint and border.
    colors = if (LocalTvMode.current) FilterChipDefaults.filterChipColors(
        labelColor = ZappColors.Soft, iconColor = ZappColors.Soft,
        selectedContainerColor = ZappColors.Coral.copy(alpha = 0.16f), selectedLabelColor = ZappColors.Chalk, selectedLeadingIconColor = ZappColors.Coral,
    ) else FilterChipDefaults.filterChipColors(
        labelColor = ZappColors.Soft, iconColor = ZappColors.Soft,
        selectedContainerColor = ZappColors.Chalk, selectedLabelColor = ZappColors.Ink, selectedLeadingIconColor = ZappColors.Ink,
    ),
    border = FilterChipDefaults.filterChipBorder(
        true, selected, selectedBorderColor = if (LocalTvMode.current) ZappColors.Coral else Color.Transparent, selectedBorderWidth = if (LocalTvMode.current) 1.dp else 0.dp,
    ),
)

/** Search fields: a filled pill, outlined in coral while typing. */
@Composable
fun searchFieldColors() = OutlinedTextFieldDefaults.colors(
    focusedContainerColor = ZappColors.Overlay, unfocusedContainerColor = ZappColors.Overlay,
    unfocusedBorderColor = Color.Transparent,
)
