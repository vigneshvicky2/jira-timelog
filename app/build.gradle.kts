import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

// Release signing key lives outside the repo (never committed). Point TIMELOG_SIGNING at a
// properties file with storeFile/storePassword/keyAlias/keyPassword, or use the default location.
// Without it, release builds fall back to the local debug key so anyone can still build.
val signingProps = Properties().also { props ->
    val path = System.getenv("TIMELOG_SIGNING")
        ?: "${System.getProperty("user.home")}/.android-keys/timelog.properties"
    val f = file(path)
    if (f.exists()) f.inputStream().use { props.load(it) }
}

android {
    namespace = "io.github.vigneshvicky2.timelog"
    compileSdk = 36

    defaultConfig {
        applicationId = "io.github.vigneshvicky2.timelog"
        minSdk = 31
        targetSdk = 36
        versionCode = 13
        versionName = "1.6.1"
    }

    signingConfigs {
        if (signingProps.isNotEmpty()) {
            create("release") {
                storeFile = file(signingProps.getProperty("storeFile"))
                storePassword = signingProps.getProperty("storePassword")
                keyAlias = signingProps.getProperty("keyAlias")
                keyPassword = signingProps.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
            signingConfig = signingConfigs.findByName("release") ?: signingConfigs.getByName("debug")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    buildFeatures { compose = true }
}

kotlin {
    compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) }
}

dependencies {
    val bom = platform("androidx.compose:compose-bom:2025.08.00")
    implementation(bom)
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.animation:animation")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    implementation("androidx.activity:activity-compose:1.10.1")
    implementation("androidx.core:core:1.15.0")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.9.2")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20250517") // the real one; Android's is a stub in unit tests
}
