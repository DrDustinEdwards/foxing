const { withAppBuildGradle } = require("expo/config-plugins");

// Readium's kotlin-toolkit AARs need core library desugaring, which Expo has no setting for (expo-build-properties dropped it in SDK
// 56); this adds the compile option and the dependency on prebuild.
const DESUGAR_LIB_VERSION = "2.1.5";

/** Adds `lines` at the top of the `name { ... }` block. */
function addTo(gradle, name, lines) {
  const block = new RegExp(`^${name}\\s*\\{\\n`, "m");
  // Without them the build breaks later, or the app does on an old phone.
  if (!block.test(gradle))
    throw new Error(
      `with-desugaring: build.gradle no longer has the "${name}" block this plugin extends.`,
    );
  return gradle.replace(block, (start) => `${start}${lines}\n`);
}

module.exports = (config) =>
  withAppBuildGradle(config, (config) => {
    const { contents } = config.modResults;
    if (contents.includes("desugar_jdk_libs")) return config;
    config.modResults.contents = addTo(
      addTo(
        contents,
        "android",
        `    compileOptions {
        coreLibraryDesugaringEnabled true
        sourceCompatibility JavaVersion.VERSION_17
        targetCompatibility JavaVersion.VERSION_17
    }`,
      ),
      "dependencies",
      `    coreLibraryDesugaring "com.android.tools:desugar_jdk_libs:${DESUGAR_LIB_VERSION}"`,
    );
    return config;
  });
