package io.tv2026.android.ui.theme

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.ExperimentalTextApi
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import io.tv2026.android.R

/**
 * Zapp's colours, the same as the desktop and Samsung / LG apps (`tailwind.config.cjs`): purple
 * ink, and lights with one role each — coral (action), turquoise (available, seen), butter
 * (ratings, favourites, warnings), neon pink (live, errors).
 */
object ZappColors {
    val Ink = Color(0xFF100D18)
    val Raised = Color(0xFF1A1626)
    val Overlay = Color(0xFF241E35)
    val Line = Color(0xFF2F2843)
    val Outline = Color(0xFF6E6588)
    val Chalk = Color(0xFFF5F2FB)
    val Soft = Color(0xFFC9C2DB)
    val Muted = Color(0xFFAAA3BF)
    val Coral = Color(0xFFFF7A59)
    val OnCoral = Color(0xFF1B0C07)
    val Turquoise = Color(0xFF3DD6C3)
    val Butter = Color(0xFFFFD36E)
    val Neon = Color(0xFFFF5C8A)
    val OnNeon = Color(0xFF22050E)
}

private val Colors = darkColorScheme(
    primary = ZappColors.Coral,
    onPrimary = ZappColors.OnCoral,
    primaryContainer = Color(0xFF5A2A20),
    onPrimaryContainer = Color(0xFFFFD9CE),
    secondary = ZappColors.Soft,
    onSecondary = ZappColors.Ink,
    secondaryContainer = Color(0xFF3D3456),
    onSecondaryContainer = ZappColors.Chalk,
    tertiary = ZappColors.Turquoise,
    onTertiary = Color(0xFF08201D),
    tertiaryContainer = Color(0xFF12302F),
    onTertiaryContainer = Color(0xFFCBF6F0),
    background = ZappColors.Ink,
    onBackground = ZappColors.Chalk,
    surface = ZappColors.Ink,
    onSurface = ZappColors.Chalk,
    surfaceVariant = ZappColors.Overlay,
    onSurfaceVariant = ZappColors.Muted,
    surfaceTint = ZappColors.Coral,
    surfaceDim = ZappColors.Ink,
    surfaceBright = Color(0xFF3D3456),
    surfaceContainerLowest = Color(0xFF0B0911),
    surfaceContainerLow = Color(0xFF14111E),
    surfaceContainer = ZappColors.Raised,
    surfaceContainerHigh = ZappColors.Raised,
    // One step off surfaceVariant: with the very same colour, Material gives cards its muted text.
    surfaceContainerHighest = Color(0xFF231D34),
    outline = ZappColors.Outline,
    outlineVariant = ZappColors.Line,
    inverseSurface = ZappColors.Chalk,
    inverseOnSurface = ZappColors.Ink,
    inversePrimary = Color(0xFFB23A1C),
    error = Color(0xFFFF7099),
    onError = ZappColors.OnNeon,
    errorContainer = Color(0xFF3A1626),
    onErrorContainer = Color(0xFFFFE0E9),
)

// Variable fonts: one file each, instantiated at the weights used (Android 8 and later).
@OptIn(ExperimentalTextApi::class)
private fun variable(file: Int, vararg weights: Int) = FontFamily(
    weights.map { Font(file, FontWeight(it), variationSettings = FontVariation.Settings(FontVariation.weight(it))) },
)

private val Body = variable(R.font.inter, 400, 500, 600, 700)

/** Titles. */
val ZappDisplay = variable(R.font.bricolage_grotesque, 600, 700, 800)

private fun TextStyle.title(weight: Int = 700) =
    copy(fontFamily = ZappDisplay, fontWeight = FontWeight(weight), letterSpacing = (-0.02).em)

private val Type = Typography().run {
    copy(
        displayLarge = displayLarge.title(800),
        displayMedium = displayMedium.title(800),
        displaySmall = displaySmall.title(800),
        headlineLarge = headlineLarge.title(800),
        headlineMedium = headlineMedium.title(800),
        headlineSmall = headlineSmall.title(800),
        titleLarge = titleLarge.title(),
        titleMedium = titleMedium.title(),
        titleSmall = titleSmall.copy(fontFamily = Body, fontWeight = FontWeight.SemiBold),
        bodyLarge = bodyLarge.copy(fontFamily = Body, letterSpacing = 0.em),
        bodyMedium = bodyMedium.copy(fontFamily = Body, letterSpacing = 0.em),
        bodySmall = bodySmall.copy(fontFamily = Body, letterSpacing = 0.em),
        labelLarge = labelLarge.copy(fontFamily = Body, fontWeight = FontWeight.SemiBold, letterSpacing = 0.em),
        labelMedium = labelMedium.copy(fontFamily = Body, letterSpacing = 0.em),
        labelSmall = labelSmall.copy(fontFamily = Body, letterSpacing = 0.em),
    )
}

private val ZappShapes = Shapes(
    extraSmall = RoundedCornerShape(8.dp),
    small = RoundedCornerShape(10.dp),
    medium = RoundedCornerShape(16.dp),
    large = RoundedCornerShape(18.dp),
    extraLarge = RoundedCornerShape(28.dp),
)

@Composable
fun ZappTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = Colors, typography = Type, shapes = ZappShapes, content = content)
}
