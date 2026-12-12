import { useState } from "react";
import { Switch } from "../components/ui/Switch.tsx";
import { Group, Row } from "../settings/SettingsParts.tsx";
import { usePersonalMemory, type MemorySettings } from "./data.ts";

export function MemoryControls() {
  const memory = usePersonalMemory();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const change = async (settings: Partial<MemorySettings>) => {
    setSaving(true);
    setError(null);
    try {
      await memory.configure(settings);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn’t save your settings.");
    } finally {
      setSaving(false);
    }
  };
  if (!memory.settings)
    return (
      <p role="status" className="text-sm text-ink-soft">
        {memory.error ?? "Loading memory settings…"}
      </p>
    );
  return (
    <Group>
      {error && (
        <p role="alert" className="text-sm text-danger-ink">
          {error}
        </p>
      )}
      <Row label="Use saved memories" hint="Your mates can use what’s saved here">
        <Switch
          label="Use saved memories"
          on={memory.settings.memoryEnabled}
          disabled={saving}
          onChange={(memoryEnabled) => void change({ memoryEnabled })}
        />
      </Row>
      <Row label="Save useful details" hint="Remember relevant details from your conversations">
        <Switch
          label="Save useful details"
          on={memory.settings.autoMemory}
          disabled={saving || !memory.settings.memoryEnabled}
          onChange={(autoMemory) => void change({ autoMemory })}
        />
      </Row>
      <Row label="Refer to past chats" hint="Look back when more context would help">
        <Switch
          label="Refer to past chats"
          on={memory.settings.historyRecall}
          disabled={saving || !memory.settings.memoryEnabled}
          onChange={(historyRecall) => void change({ historyRecall })}
        />
      </Row>
    </Group>
  );
}
