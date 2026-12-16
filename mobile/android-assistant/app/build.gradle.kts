plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
    id("org.jetbrains.kotlin.plugin.serialization")
}

// Compile the desktop schedule parser from the same checkout into a network-free asset.
val repoRoot = rootDir.resolve("../..").canonicalFile
val captureAssets = layout.buildDirectory.dir("generated/captureAssets")
val bundleCapture by tasks.registering(Exec::class) {
    workingDir(repoRoot)
    inputs.dir(repoRoot.resolve("src/shared"))
    inputs.files(repoRoot.resolve("package-lock.json"), repoRoot.resolve("config/tsconfig.base.json"))
    val output = captureAssets.get().file("capture.js").asFile
    outputs.file(output)
    commandLine("node", "node_modules/esbuild/bin/esbuild", "src/shared/parse/capture.ts",
        "--bundle", "--minify", "--tsconfig=config/tsconfig.base.json", "--target=chrome90",
        "--global-name=Shiyu", "--outfile=$output")
}
tasks.named("preBuild").configure { dependsOn(bundleCapture) }

android {
    namespace = "com.personalassistant.mobile"
    compileSdk = 35
    sourceSets["main"].assets.srcDir(captureAssets)

    defaultConfig {
        applicationId = "com.personalassistant.mobile"
        minSdk = 26
        targetSdk = 35
        versionCode = 2
        versionName = "1.1.0"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        compose = true
    }

    packaging {
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
        }
    }
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2025.04.00")
    implementation(composeBom)

    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.activity:activity-compose:1.10.1")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.8.7")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.8.7")

    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")

    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.8.0")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("androidx.datastore:datastore-preferences:1.1.4")
    implementation("com.google.mlkit:text-recognition-chinese:16.0.1")

    testImplementation("junit:junit:4.13.2")
    androidTestImplementation("androidx.test.ext:junit:1.1.5")
    androidTestImplementation("androidx.test:runner:1.5.2")
}
