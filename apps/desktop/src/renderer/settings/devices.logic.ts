import { timeAgo } from "../places/places.logic.ts";

/**
 * Where you're signed in (GET /v1/devices, apps/api/src/devices.ts): phones that get your
 * notifications, by an id that isn't their push token, and computers linked through this app.
 */
export type SignedInDevices = {
  phones: { id: string; timezone: string; updatedAt: string }[];
  computers: { id: string; name: string | null; platform: string | null; online: boolean; lastSeenAt: string | null }[];
};

export type DeviceRow = { key: string; id: string; kind: "phone" | "computer"; name: string; detail: string; current: boolean };

const PLATFORM: Record<string, string> = { win32: "Windows", darwin: "Mac", linux: "Linux" };

/** One row per device: this computer first, then the other computers, then phones. */
export function deviceRows(devices: SignedInDevices, thisDeviceId: string | null, now: number): DeviceRow[] {
  const computers = devices.computers.map((computer): DeviceRow => {
    const current = computer.id === thisDeviceId;
    const platform = computer.platform ? PLATFORM[computer.platform] : undefined;
    const name = computer.name || (platform ? `${platform} computer` : "Computer");
    const seen = computer.online ? "Online now" : computer.lastSeenAt ? `Last seen ${timeAgo(new Date(computer.lastSeenAt).getTime(), now)}` : "Not seen yet";
    return { key: `computer:${computer.id}`, id: computer.id, kind: "computer", name, detail: current ? "This computer. To leave it, sign out below." : platform && computer.name ? `${platform} · ${seen}` : seen, current };
  });
  const phones = devices.phones.map((phone): DeviceRow => ({
    key: `phone:${phone.id}`,
    id: phone.id,
    kind: "phone",
    name: "Phone",
    detail: `Gets your notifications · updated ${timeAgo(new Date(phone.updatedAt).getTime(), now)}`,
    current: false,
  }));
  return [...computers.filter((row) => row.current), ...computers.filter((row) => !row.current), ...phones];
}
