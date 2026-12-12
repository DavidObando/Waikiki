#define MyAppName 'Waikiki'
#define MyProgramExe 'Waikiki.exe'
#define MyCompany 'DavidObando'
#ifndef MyAppVersion
  #define MyAppVersion '0.1.0'
#endif
#ifndef MySourceDir
  #define MySourceDir '..\Waikiki.App\bin\Release\net11.0\publish'
#endif
#ifndef MyArchitecture
  #define MyArchitecture 'x64'
#endif

[Setup]
AppId={{2BB79A6C-5182-4143-9FAE-886C3D3602F9}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} {#MyAppVersion}
AppCopyright=Copyright (c) 2026 {#MyCompany}
VersionInfoVersion={#MyAppVersion}
VersionInfoCompany={#MyCompany}
AppPublisher={#MyCompany}
AppPublisherURL=https://github.com/{#MyCompany}/{#MyAppName}

SetupIconFile=..\Waikiki.App\Resources\waikiki.ico
OutputBaseFilename={#MyAppName}-{#MyAppVersion}-win-{#MyArchitecture}-Setup
DefaultGroupName={#MyAppName}
DefaultDirName={autopf}\{#MyAppName}
UninstallDisplayIcon={app}\{#MyProgramExe}
OutputDir=..\..\..\artifacts
SolidCompression=yes
Compression=lzma2

DisableWelcomePage=no
WizardStyle=modern
AllowNoIcons=yes
DisableDirPage=yes
DisableProgramGroupPage=yes

PrivilegesRequired=admin
PrivilegesRequiredOverridesAllowed=dialog

#if MyArchitecture == "arm64"
ArchitecturesAllowed=arm64
ArchitecturesInstallIn64BitMode=arm64
#else
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
#endif

[Languages]
Name: "en"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[Files]
Source: "{#MySourceDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs; Excludes: "*.pdb"

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyProgramExe}"
Name: "{group}\{cm:UninstallProgram,{#MyAppName}}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyProgramExe}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#MyProgramExe}"; Description: "{cm:LaunchProgram,{#MyAppName}}"; Flags: nowait postinstall skipifsilent
