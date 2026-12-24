import ExpoModulesCore

// Marks a folder, with everything in it, as left out of iCloud and computer backups. expo-file-system has no call for it.
public class BackupExcludeModule: Module {
  public func definition() -> ModuleDefinition {
    Name("BackupExclude")

    AsyncFunction("exclude") { (folder: URL) in
      var folder = folder
      var values = URLResourceValues()
      values.isExcludedFromBackup = true
      try folder.setResourceValues(values)
    }
  }
}
