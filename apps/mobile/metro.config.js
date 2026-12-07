const { getDefaultConfig } = require("expo/metro-config");
const { withNativeWind: wrapper0 } = require("nativewind/metro");

let config = getDefaultConfig(__dirname);
config = wrapper0(config, {
  "input": "./src/global.css"
});

config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName.endsWith(".js")) {
    const tsModuleName = moduleName.slice(0, -3) + ".ts";
    try {
      return context.resolveRequest(context, tsModuleName, platform);
    } catch {
    }
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
