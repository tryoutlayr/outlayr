Pod::Spec.new do |s|
  s.name           = 'PrivacyCover'
  s.version        = '1.0.0'
  s.summary        = 'Covers the app from the moment it leaves until the app lock has answered'
  s.author         = ''
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = { :ios => '18.0' }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.dependency 'React-RCTFabric'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,mm,swift}"
  s.resource_bundles = { 'PrivacyCover' => ['PrivacyCover.xcassets'] }
end
