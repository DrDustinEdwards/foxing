const { mkdirSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require("expo/config-plugins");

// What Android leaves out of its backup, and out of a move to a new phone: the downloaded books and saved pages (lib/book-file.ts),
// which would pass the backup's 25 MB cap and stop it altogether, and expo-secure-store's sign-in, whose key never leaves the phone.
const EXCLUDED = `<exclude domain="file" path="offline/"/>
    <exclude domain="sharedpref" path="SecureStore"/>`;

const FILES = {
  // Android 11 and older.
  foxing_backup_rules: `<full-backup-content>
    ${EXCLUDED}
</full-backup-content>`,
  foxing_data_extraction_rules: `<data-extraction-rules>
  <cloud-backup>
    ${EXCLUDED}
  </cloud-backup>
  <device-transfer>
    ${EXCLUDED}
  </device-transfer>
</data-extraction-rules>`,
};

function withBackupRules(config) {
  const written = withDangerousMod(config, [
    "android",
    (config) => {
      const dir = join(config.modRequest.platformProjectRoot, "app/src/main/res/xml");
      mkdirSync(dir, { recursive: true });
      for (const [name, rules] of Object.entries(FILES))
        writeFileSync(
          join(dir, `${name}.xml`),
          `<?xml version="1.0" encoding="utf-8"?>\n${rules}\n`,
        );
      return config;
    },
  ]);
  return withAndroidManifest(written, (config) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(config.modResults);
    app.$["android:fullBackupContent"] = "@xml/foxing_backup_rules";
    app.$["android:dataExtractionRules"] = "@xml/foxing_data_extraction_rules";
    return config;
  });
}

module.exports = withBackupRules;
module.exports.FILES = FILES;
