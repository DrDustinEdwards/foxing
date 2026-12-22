const { withGradleProperties, withPlugins } = require("expo/config-plugins");

// Everything a Foxing video room needs from the native build, in one place: Cloudflare RealtimeKit's own two plugins, with the
// sentences the phone shows when the camera and the microphone are asked for, and the Gradle property its quickstart ("Android")
// requires for a release build's dexing. The camera sentence is expo-camera's, set in app.json: one sentence covers both uses.
// In app.json this sits before expo-camera, which is told to ask for no microphone and would drop the sentence set here.
const SDK = "@cloudflare/realtimekit-react-native";
const DEXING = "android.useFullClasspathForDexingTransform";

// Until the room's screen and its packages are in, this changes nothing.
function installed() {
  try {
    require.resolve(`${SDK}/package.json`);
    return true;
  } catch {
    return false;
  }
}

module.exports = (config) => {
  if (!installed()) return config;
  const built = withGradleProperties(config, (config) => {
    config.modResults = config.modResults.filter((p) => p.key !== DEXING);
    config.modResults.push({ type: "property", key: DEXING, value: "true" });
    return config;
  });
  return withPlugins(built, [
    [
      SDK,
      {
        microphonePermission: "Foxing uses the microphone when you turn it on in a video room.",
        // Nothing in a room reads the photo library.
        libraryPermission: false,
      },
    ],
    "@cloudflare/react-native-webrtc",
  ]);
};
