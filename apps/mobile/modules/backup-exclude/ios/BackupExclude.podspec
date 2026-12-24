Pod::Spec.new do |s|
  s.name           = 'BackupExclude'
  s.version        = '1.0.0'
  s.summary        = 'Keeps a folder out of the iPhone backup'
  s.license        = 'UNLICENSED'
  s.author         = 'Foxing'
  s.homepage       = 'https://foxing.app'
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.swift"
end
