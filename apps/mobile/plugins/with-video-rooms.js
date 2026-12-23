const { withGradleProperties, withPlugins } = require("expo/config-plugins");

// Everything a Foxing video room needs from the native build, in one place: Cloudflare RealtimeKit's own two plugins, with the
// sentences the phone shows when the camera and the microphone are asked for, and the Gradle property its quickstart ("Android")
// requires for a release build's dexing. Nothing else in the app uses the camera or the microphone.
const SDK = "@cloudflare/realtimekit-react-native";
const DEXING = "android.useFullClasspathForDexingTransform";

module.exports = (config) => {
  const built = withGradleProperties(config, (config) => {
    config.modResults = config.modResults.filter((p) => p.key !== DEXING);
    config.modResults.push({ type: "property", key: DEXING, value: "true" });
    return config;
  });
  return withPlugins(built, [
    [
      SDK,
      {
        cameraPermission: "Foxing uses the camera when you turn it on in a video room.",
        microphonePermission: "Foxing uses the microphone when you turn it on in a video room.",
        // Nothing in a room reads the photo library.
        libraryPermission: false,
      },
    ],
    "@cloudflare/react-native-webrtc",
  ]);
};
