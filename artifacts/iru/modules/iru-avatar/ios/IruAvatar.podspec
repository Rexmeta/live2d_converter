Pod::Spec.new do |s|
  s.name = 'IruAvatar'
  s.version = '1.0.0'
  s.summary = 'Iru Studio private widget bridge'
  s.author = 'Iru Studio'
  s.license = 'Proprietary'
  s.homepage = 'https://replit.com'
  s.source = { :path => '.' }
  s.platform = :ios, '16.4'
  s.swift_version = '5.9'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '*.swift'
  s.frameworks = 'WidgetKit'
end
