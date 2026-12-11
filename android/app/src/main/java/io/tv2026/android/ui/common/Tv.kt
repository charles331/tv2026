package io.tv2026.android.ui.common

import android.app.UiModeManager
import android.content.Context
import android.content.pm.PackageManager
import android.content.res.Configuration
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.drawOutline
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.scale
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.unit.dp
import io.tv2026.android.core.settings.UiMode

/** True when the TV layout is in use (side menu, bigger posters, overscan margins). */
val LocalTvMode = compositionLocalOf { false }

/** Android TV / Google TV boxes (Homatics…): leanback feature or TV UI mode. */
fun isTvDevice(context: Context): Boolean {
    val ui = context.getSystemService(Context.UI_MODE_SERVICE) as? UiModeManager
    return ui?.currentModeType == Configuration.UI_MODE_TYPE_TELEVISION ||
        context.packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK)
}

fun useTvLayout(mode: UiMode, context: Context): Boolean = when (mode) {
    UiMode.AUTO -> isTvDevice(context)
    UiMode.PHONE -> false
    UiMode.TV -> true
}

/**
 * Makes the remote-control focus obvious: a primary-colour outline and a slight
 * zoom on the focused element. Put it BEFORE clickable/selectable in the chain
 * (it watches the focus of what follows). Invisible on touch screens, where
 * nothing is focused.
 */
fun Modifier.tvFocus(
    shape: Shape = RoundedCornerShape(8.dp),
    zoom: Float = 1.05f,
    /** Draw the outline inside the bounds, for elements whose parent clips (side menu). */
    inside: Boolean = false,
): Modifier = composed {
    var focused by remember { mutableStateOf(false) }
    val color = MaterialTheme.colorScheme.primary
    this
        .onFocusChanged { focused = it.hasFocus }
        .then(
            if (!focused) Modifier
            else Modifier.scale(zoom).drawWithContent {
                drawContent()
                // Drawn just outside the element so it never hides its edges (text…).
                val stroke = 3.dp.toPx()
                val grow = if (inside) -stroke / 2 else 3.dp.toPx() + stroke / 2
                val outline = shape.createOutline(
                    Size(size.width + 2 * grow, size.height + 2 * grow), layoutDirection, this,
                )
                translate(-grow, -grow) { drawOutline(outline, color, style = Stroke(stroke)) }
            },
        )
}

/** On TV the keyboard must not pop up just because the focus passes over a field. */
@Composable
fun tvKeyboard(base: KeyboardOptions = KeyboardOptions.Default): KeyboardOptions =
    if (LocalTvMode.current) base.copy(showKeyboardOnFocus = false) else base

/** Edit state of a text field on TV: read-only (no keyboard) until OK is pressed. */
@Stable
class TvField internal constructor(private val tv: Boolean) {
    internal var editing by mutableStateOf(false)
    /** Pass to the field's `readOnly`: no input session, hence no keyboard, while browsing. */
    val readOnly: Boolean get() = tv && !editing
}

@Composable
fun rememberTvField(): TvField {
    val tv = LocalTvMode.current
    return remember(tv) { TvField(tv) }
}

/**
 * Remote-friendly text field: the arrows leave the field instead of moving the
 * cursor; OK switches it to editing and opens the keyboard; leaving it ends the
 * editing. Use with `readOnly = field.readOnly` and [tvKeyboard].
 */
fun Modifier.tvTextField(field: TvField): Modifier = composed {
    if (!LocalTvMode.current) return@composed this
    val focus = LocalFocusManager.current
    val keyboard = LocalSoftwareKeyboardController.current
    LaunchedEffect(field.editing) {
        if (field.editing) { delay(80); keyboard?.show() }
    }
    this
        .onFocusChanged { if (!it.isFocused) field.editing = false }
        .onPreviewKeyEvent { e ->
            val handled = e.key in TV_FIELD_KEYS
            // Releases are swallowed too, so the field never reacts to half a key press.
            if (e.type != KeyEventType.KeyDown) return@onPreviewKeyEvent handled
            when (e.key) {
                Key.DirectionDown -> focus.moveFocus(FocusDirection.Down)
                Key.DirectionUp -> focus.moveFocus(FocusDirection.Up)
                // Left/right reach the side menu and the field's ✕ / micro buttons.
                Key.DirectionLeft -> focus.moveFocus(FocusDirection.Left)
                Key.DirectionRight -> focus.moveFocus(FocusDirection.Right)
                Key.DirectionCenter, Key.Enter, Key.NumPadEnter -> {
                    if (field.editing) keyboard?.show() else field.editing = true
                    true
                }
                else -> false
            }
        }
}

private val TV_FIELD_KEYS = setOf(
    Key.DirectionDown, Key.DirectionUp, Key.DirectionLeft, Key.DirectionRight,
    Key.DirectionCenter, Key.Enter, Key.NumPadEnter,
)

/**
 * TV: Back pressed inside a long list runs [onBack] — scroll to the top and focus the
 * search field — instead of leaving the page. Only while the focus is in this list,
 * so Back on the search field still goes to the side menu.
 */
fun Modifier.tvBackToTop(onBack: suspend () -> Unit): Modifier = composed {
    if (!LocalTvMode.current) return@composed this
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    onPreviewKeyEvent { e ->
        if (e.key != Key.Back) return@onPreviewKeyEvent false
        // The activity acts on the release; swallow both halves of the press.
        if (e.type == KeyEventType.KeyUp) scope.launch { runCatching { onBack() } }
        true
    }
}
