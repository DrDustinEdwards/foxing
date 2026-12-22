const { withPodfile } = require("expo/config-plugins");

// react-native-readium's iPhone setup (its install page): Readium's own pod specs as a source,
// `readium_pods` in the app target and `readium_post_install` after React Native's. The Podfile is
// generated on prebuild, so they are added here, with the requires that define the two helpers.
const HEAD = `source 'https://github.com/readium/podspecs'
source 'https://cdn.cocoapods.org/'
readium_scripts = File.join(File.dirname(\`node --print "require.resolve('react-native-readium/package.json')"\`), "scripts")
require File.join(readium_scripts, "readium_pods")
require File.join(readium_scripts, "readium_post_install")
`;

function addReadium(podfile) {
  if (podfile.includes("readium_pods")) return podfile;
  const withPods = podfile.replace(
    /^(\s*)use_expo_modules!.*$/m,
    (line, indent) => `${line}\n${indent}readium_pods`,
  );
  const withPostInstall = withPods.replace(
    /^(\s*)react_native_post_install\([\s\S]*?^\1\)$/m,
    (call, indent) => `${call}\n${indent}readium_post_install(installer)`,
  );
  if (withPods === podfile || withPostInstall === withPods) {
    throw new Error("with-readium-pods: the Podfile no longer has the lines this plugin extends.");
  }
  return HEAD + withPostInstall;
}

module.exports = (config) =>
  withPodfile(config, (config) => {
    config.modResults.contents = addReadium(config.modResults.contents);
    return config;
  });
