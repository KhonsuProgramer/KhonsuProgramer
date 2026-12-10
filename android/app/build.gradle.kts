import org.jetbrains.kotlin.gradle.dsl.JvmTarget
import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
    id("org.jetbrains.kotlin.plugin.serialization")
}

/**
 * Clave de firma fija para que cada versión nueva se instale encima de la anterior.
 * Se busca en este orden:
 *  1. Variables de entorno (GitHub Actions): KHONSU_KEYSTORE_FILE, KHONSU_KEYSTORE_PASSWORD,
 *     KHONSU_KEY_ALIAS, KHONSU_KEY_PASSWORD.
 *  2. android/keystore.properties (nunca se sube al repositorio): storeFile, storePassword,
 *     keyAlias, keyPassword.
 * Si no hay ninguna, la versión release se firma con la clave de depuración y se avisa.
 */
data class ReleaseKey(val file: File, val storePassword: String, val alias: String, val keyPassword: String)

val releaseKey: ReleaseKey? = run {
    val env = System.getenv()
    env["KHONSU_KEYSTORE_FILE"]?.takeIf { it.isNotBlank() }?.let { path ->
        return@run ReleaseKey(file(path), env.getValue("KHONSU_KEYSTORE_PASSWORD"),
            env["KHONSU_KEY_ALIAS"] ?: "khonsupad", env["KHONSU_KEY_PASSWORD"] ?: env.getValue("KHONSU_KEYSTORE_PASSWORD"))
    }
    val propsFile = rootProject.file("keystore.properties")
    if (!propsFile.exists()) return@run null
    val p = Properties().apply { propsFile.inputStream().use { load(it) } }
    ReleaseKey(rootProject.file(p.getProperty("storeFile")), p.getProperty("storePassword"),
        p.getProperty("keyAlias", "khonsupad"), p.getProperty("keyPassword") ?: p.getProperty("storePassword"))
}
if (releaseKey == null) logger.warn("KhonsuPad: sin clave de firma fija; el APK release se firma con la clave de depuración.")

// En GitHub Actions cada compilación sube el número de versión, para que Android acepte la actualización.
val buildNumber = System.getenv("GITHUB_RUN_NUMBER")?.toIntOrNull()

android {
    namespace = "com.khonsu.pad"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.khonsu.pad"
        minSdk = 26
        targetSdk = 35
        versionCode = (buildNumber ?: 0) + 1
        versionName = if (buildNumber != null) "1.0.$buildNumber" else "1.0.0-local"
    }

    signingConfigs {
        if (releaseKey != null) create("release") {
            storeFile = releaseKey.file
            storePassword = releaseKey.storePassword
            keyAlias = releaseKey.alias
            keyPassword = releaseKey.keyPassword
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.findByName("release") ?: signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures { compose = true }

    packaging { resources.excludes += "/META-INF/{AL2.0,LGPL2.1}" }

    testOptions {
        unitTests {
            isIncludeAndroidResources = true
            all {
                it.systemProperty("cliReceiver", System.getProperty("cliReceiver") ?: "")
                it.systemProperty("screenshotDir", rootProject.file("../docs/screenshots").absolutePath)
            }
        }
    }
}

kotlin { compilerOptions { jvmTarget.set(JvmTarget.JVM_17) } }

dependencies {
    implementation(project(":core"))

    val composeBom = platform("androidx.compose:compose-bom:2024.12.01")
    implementation(composeBom)
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-graphics")
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.material3:material3")
    debugImplementation("androidx.compose.ui:ui-tooling")

    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("com.journeyapps:zxing-android-embedded:4.3.0")
    implementation("com.google.zxing:core:3.5.3")

    // Pruebas de interfaz en la JVM (sin emulador)
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.robolectric:robolectric:4.14.1")
    testImplementation("androidx.compose.ui:ui-test-junit4")
    debugImplementation("androidx.compose.ui:ui-test-manifest")
}
