import { useEffect, useState } from "react";
import { Switch } from "../components/ui/Switch.tsx";
import { setPreference, usePreferences } from "./preferences.ts";
import { platform } from "../platform.ts";
import { Group, Row, Select, SettingsPage } from "./SettingsParts.tsx";

export function AboutSettings() {
  const { updates } = usePreferences();
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    platform.appInfo().then((info) => live && setVersion(info?.version ?? "web"));
    return () => {
      live = false;
    };
  }, []);
  return (
    <SettingsPage title="About" description={version === "web" ? "Mates in your browser" : version ? `Mates for desktop ${version}` : "Mates for desktop"}>
      {platform.isDesktop && <Group title="Updates">
        <Row label="Update automatically" hint="Installs when you next open Mates">
          <Switch label="Update automatically" on={updates.automatic} onChange={(automatic) => setPreference("updates", { automatic })} />
        </Row>
        <Row label="Update track" hint={updates.track === "nightly" ? "Early builds with the latest changes" : "Recommended for everyday use"}>
          <Select
            label="Update track"
            value={updates.track}
            options={[{ value: "stable", label: "Stable" }, { value: "nightly", label: "Nightly" }]}
            onChange={(track) => setPreference("updates", { track })}
          />
        </Row>
      </Group>}
    </SettingsPage>
  );
}
