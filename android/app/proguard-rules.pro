# kotlinx.serialization
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.**
-keepclassmembers class kotlinx.serialization.json.** { *** Companion; }
-keepclasseswithmembers class kotlinx.serialization.json.** { kotlinx.serialization.KSerializer serializer(...); }
-keep,includedescriptorclasses class com.khonsu.pad.**$$serializer { *; }
-keepclassmembers class com.khonsu.pad.** { *** Companion; }
-keepclasseswithmembers class com.khonsu.pad.** { kotlinx.serialization.KSerializer serializer(...); }
# Puente JavaScript del modo nube
-keepclassmembers class com.khonsu.pad.cloud.CloudBridge { @android.webkit.JavascriptInterface <methods>; }
