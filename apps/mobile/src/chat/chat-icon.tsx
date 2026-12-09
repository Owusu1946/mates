import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import Activity01Icon from "@hugeicons/core-free-icons/Activity01Icon";
import AiBrain01Icon from "@hugeicons/core-free-icons/AiBrain01Icon";
import Clock01Icon from "@hugeicons/core-free-icons/Clock01Icon";
import DiceFaces03Icon from "@hugeicons/core-free-icons/DiceFaces03Icon";
import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import ArrowUp02Icon from "@hugeicons/core-free-icons/ArrowUp02Icon";
import Attachment01Icon from "@hugeicons/core-free-icons/Attachment01Icon";
import Camera01Icon from "@hugeicons/core-free-icons/Camera01Icon";
import CameraRotated01Icon from "@hugeicons/core-free-icons/CameraRotated01Icon";
import Cancel01Icon from "@hugeicons/core-free-icons/Cancel01Icon";
import Cursor02Icon from "@hugeicons/core-free-icons/Cursor02Icon";
import KeyboardIcon from "@hugeicons/core-free-icons/KeyboardIcon";
import Maximize02Icon from "@hugeicons/core-free-icons/Maximize02Icon";
import Minimize02Icon from "@hugeicons/core-free-icons/Minimize02Icon";
import PowerIcon from "@hugeicons/core-free-icons/PowerIcon";
import CheckIcon from "@hugeicons/core-free-icons/CheckIcon";
import ClipboardIcon from "@hugeicons/core-free-icons/ClipboardIcon";
import Copy01Icon from "@hugeicons/core-free-icons/Copy01Icon";
import Edit02Icon from "@hugeicons/core-free-icons/Edit02Icon";
import FlashIcon from "@hugeicons/core-free-icons/FlashIcon";
import FlashOffIcon from "@hugeicons/core-free-icons/FlashOffIcon";
import Image01Icon from "@hugeicons/core-free-icons/Image01Icon";
import MenuTwoLineIcon from "@hugeicons/core-free-icons/MenuTwoLineIcon";
import Mic01Icon from "@hugeicons/core-free-icons/Mic01Icon";
import Link01Icon from "@hugeicons/core-free-icons/Link01Icon";
import MessageAdd01Icon from "@hugeicons/core-free-icons/MessageAdd01Icon";
import Message01Icon from "@hugeicons/core-free-icons/Message01Icon";
import Sun03Icon from "@hugeicons/core-free-icons/Sun03Icon";
import UserGroup02Icon from "@hugeicons/core-free-icons/UserGroup02Icon";
import MoreHorizontalIcon from "@hugeicons/core-free-icons/MoreHorizontalIcon";
import RefreshIcon from "@hugeicons/core-free-icons/RefreshIcon";
import ScanIcon from "@hugeicons/core-free-icons/ScanIcon";
import Search01Icon from "@hugeicons/core-free-icons/Search01Icon";
import Globe02Icon from "@hugeicons/core-free-icons/Globe02Icon";
import Settings01Icon from "@hugeicons/core-free-icons/Settings01Icon";
import SentIcon from "@hugeicons/core-free-icons/SentIcon";
import StopIcon from "@hugeicons/core-free-icons/StopIcon";
import ThumbsDownIcon from "@hugeicons/core-free-icons/ThumbsDownIcon";
import ThumbsUpIcon from "@hugeicons/core-free-icons/ThumbsUpIcon";
import Call02FreeIcons from "@hugeicons/core-free-icons/Call02Icon";
import ComputerFreeIcons from "@hugeicons/core-free-icons/ComputerIcon";
import CallEnd01Icon from "@hugeicons/core-free-icons/CallEnd01Icon";
import MicOff01Icon from "@hugeicons/core-free-icons/MicOff01Icon";
import VolumeHighIcon from "@hugeicons/core-free-icons/VolumeHighIcon";
import VolumeOffIcon from "@hugeicons/core-free-icons/VolumeOffIcon";
import UserAdd01Icon from "@hugeicons/core-free-icons/UserAdd01Icon";
import ClosedCaptionIcon from "@hugeicons/core-free-icons/ClosedCaptionIcon";
import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import ArrowDown02Icon from "@hugeicons/core-free-icons/ArrowDown02Icon";
import Presentation01Icon from "@hugeicons/core-free-icons/Presentation01Icon";
import Share08Icon from "@hugeicons/core-free-icons/Share08Icon";
import Undo02Icon from "@hugeicons/core-free-icons/Undo02Icon";
import CubeIcon from "@hugeicons/core-free-icons/CubeIcon";
import SparklesIcon from "@hugeicons/core-free-icons/SparklesIcon";
import Delete02Icon from "@hugeicons/core-free-icons/Delete02Icon";
import Pin02Icon from "@hugeicons/core-free-icons/Pin02Icon";
import PinOffIcon from "@hugeicons/core-free-icons/PinOffIcon";
import { HugeiconsIcon } from "@/components/ui/hugeicon";

const icons = {
  add: Add01Icon,
  call: Call02FreeIcons,
  computer: ComputerFreeIcons,
  callEnd: CallEnd01Icon,
  micOff: MicOff01Icon,
  speaker: VolumeHighIcon,
  speakerOff: VolumeOffIcon,
  addUser: UserAdd01Icon,
  captions: ClosedCaptionIcon,
  chevronDown: ArrowDown01Icon,
  arrowDown: ArrowDown02Icon,
  arrowUp: ArrowUp02Icon,
  camera: Camera01Icon,
  chevronLeft: ArrowLeft01Icon,
  close: Cancel01Icon,
  cursor: Cursor02Icon,
  keyboard: KeyboardIcon,
  expand: Maximize02Icon,
  collapse: Minimize02Icon,
  power: PowerIcon,
  files: Attachment01Icon,
  flash: FlashIcon,
  flashOff: FlashOffIcon,
  flip: CameraRotated01Icon,
  more: MoreHorizontalIcon,
  photos: Image01Icon,
  scan: ScanIcon,
  mic: Mic01Icon,
  menu: MenuTwoLineIcon,
  search: Search01Icon,
  globe: Globe02Icon,
  feed: Activity01Icon,
  ideas: AiBrain01Icon,
  sparkles: SparklesIcon,
  tasks: ClipboardIcon,
  connections: Link01Icon,
  compose: MessageAdd01Icon,
  texting: Message01Icon,
  friends: UserGroup02Icon,
  morningBrief: Sun03Icon,
  send: SentIcon,
  stop: StopIcon,
  copy: Copy01Icon,
  check: CheckIcon,
  reload: RefreshIcon,
  settings: Settings01Icon,
  edit: Edit02Icon,
  thumbsUp: ThumbsUpIcon,
  thumbsDown: ThumbsDownIcon,
  previous: ArrowLeft01Icon,
  next: ArrowRight01Icon,
  shuffle: DiceFaces03Icon,
  clock: Clock01Icon,
  presentation: Presentation01Icon,
  share: Share08Icon,
  undo: Undo02Icon,
  cube: CubeIcon,
  pin: Pin02Icon,
  unpin: PinOffIcon,
  delete: Delete02Icon,
};

export type ChatIconName = keyof typeof icons;

export function ChatIcon({
  name,
  color,
  size = 20,
}: {
  name: keyof typeof icons;
  color: string;
  size?: number;
}) {
  return <HugeiconsIcon
      icon={icons[name]}
      size={size}
      color={color}
      strokeWidth={1.8}
    />;
}
