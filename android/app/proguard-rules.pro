# kotlinx.serialization is used through the JsonElement tree only (no @Serializable classes yet).
-dontwarn org.slf4j.**

# libVLC: native code calls back into these classes through JNI.
-keep class org.videolan.libvlc.** { *; }
-dontwarn org.videolan.**
