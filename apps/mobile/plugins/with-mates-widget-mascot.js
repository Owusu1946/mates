const fs = require("node:fs");
const path = require("node:path");
const { withDangerousMod, withXcodeProject } = require("expo/config-plugins");

// Listed before expo-widgets in app.json. Xcode mods run last-registered first, so this plugin
// runs after that package creates the widget target and can attach the mate shape asset catalog.
const TARGET_NAME = "ExpoWidgetsTarget";
const unquote = (value) => typeof value === "string" ? value.replace(/^"|"$/g, "") : "";
const CATALOG_NAME = "Assets.xcassets";

function withMatesWidgetMascot(config) {
  config = withDangerousMod(config, ["ios", async (modConfig) => {
    const projectRoot = modConfig.modRequest.platformProjectRoot;
    const source = path.join(modConfig.modRequest.projectRoot, "assets/widget-shapes");
    const catalog = path.join(projectRoot, TARGET_NAME, CATALOG_NAME);
    fs.mkdirSync(catalog, { recursive: true });
    fs.writeFileSync(path.join(catalog, "Contents.json"), JSON.stringify({
      info: { author: "xcode", version: 1 },
    }, null, 2));

    for (const filename of fs.readdirSync(source).filter((file) => file.endsWith(".svg"))) {
      const name = path.basename(filename, ".svg");
      const imageSet = path.join(catalog, `MateShape_${name}.imageset`);
      fs.mkdirSync(imageSet, { recursive: true });
      fs.copyFileSync(path.join(source, filename), path.join(imageSet, filename));
      fs.writeFileSync(path.join(imageSet, "Contents.json"), JSON.stringify({
        images: [{ filename, idiom: "universal" }],
        info: { author: "xcode", version: 1 },
        properties: { "preserves-vector-representation": true, "template-rendering-intent": "original" },
      }, null, 2));
    }

    return modConfig;
  }]);

  return withXcodeProject(config, (modConfig) => {
    const project = modConfig.modResults;
    const targets = project.pbxNativeTargetSection();
    const targetEntry = Object.entries(targets).find(([, target]) => unquote(target?.name) === TARGET_NAME);
    if (!targetEntry) throw new Error(`Could not find the ${TARGET_NAME} Xcode target`);
    const [targetUuid, target] = targetEntry;

    const groups = project.hash.project.objects.PBXGroup;
    const targetGroup = Object.entries(groups).find(([, group]) =>
      unquote(group?.name) === TARGET_NAME && unquote(group?.path) === TARGET_NAME
    );
    if (!targetGroup) throw new Error(`Could not find the ${TARGET_NAME} Xcode group`);

    const resourcePhaseExists = target.buildPhases.some((phase) =>
      phase.comment === "Resources" && project.hash.project.objects.PBXResourcesBuildPhase?.[phase.value]
    );
    if (!resourcePhaseExists) {
      project.addBuildPhase([], "PBXResourcesBuildPhase", "Resources", targetUuid);
    }

    const catalogPath = CATALOG_NAME;
    if (!project.hasFile(catalogPath)) {
      project.addResourceFile(catalogPath, {
        target: targetUuid,
        lastKnownFileType: "folder.assetcatalog",
      }, targetGroup[0]);
    }

    return modConfig;
  });
}

module.exports = withMatesWidgetMascot;
