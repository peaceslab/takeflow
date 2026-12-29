import type { LucideIcon } from "lucide-react";
import {
  Archive,
  ArchiveRestore,
  ArrowDownWideNarrow,
  ArrowLeft,
  ArrowUp,
  ArrowUpNarrowWide,
  Check,
  ChevronDown,
  Copy,
  Download,
  Ellipsis,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Frame,
  Globe,
  History,
  Image,
  Inbox,
  Info,
  LayoutGrid,
  Lock,
  Maximize2,
  Menu,
  MessageCircle,
  Minus,
  Music,
  PanelLeft,
  Pencil,
  PersonStanding,
  Pin,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Square,
  Star,
  Trash2,
  Upload,
  User,
  Video,
  Volume2,
  WandSparkles,
  Wrench,
  X,
} from "lucide-react";

type IconProps = { className?: string };

function iconClass(className?: string) {
  const hasSize = Boolean(className && /\b(?:size-|h-|w-)/.test(className));
  return [hasSize ? "shrink-0" : "size-4 shrink-0", className].filter(Boolean).join(" ");
}

function icon(Icon: LucideIcon) {
  function AppIcon({ className }: IconProps) {
    return <Icon className={iconClass(className)} aria-hidden />;
  }
  return AppIcon;
}

export const IconSpark = icon(Sparkles);
export const IconAstroid = icon(Sparkles);
export const IconFolder = icon(Folder);
export const IconCanvas = icon(Frame);
export const IconWrench = icon(Wrench);
export const IconChat = icon(MessageCircle);
export const IconMenu = icon(Menu);
export const IconPanel = icon(PanelLeft);
export const IconPlus = icon(Plus);
export const IconSend = icon(ArrowUp);
export const IconChevron = icon(ChevronDown);
export const IconCheck = icon(Check);
export const IconImage = icon(Image);
export const IconVideo = icon(Video);
export const IconMusic = icon(Music);
export const IconWave = icon(Volume2);
export const IconPerson = icon(User);
export const IconMotion = icon(PersonStanding);
export const IconSliders = icon(SlidersHorizontal);
export const IconGear = icon(Settings);
export const IconPencil = icon(Pencil);
export const IconArchive = icon(Archive);
export const IconPin = icon(Pin);
export const IconTrash = icon(Trash2);
export const IconRestore = icon(ArchiveRestore);
export const IconDownload = icon(Download);
export const IconRefresh = icon(RefreshCw);
export const IconExpand = icon(Maximize2);
export const IconClose = icon(X);
export const IconMinus = icon(Minus);
export const IconPlusSmall = IconPlus;
export const IconSkill = icon(WandSparkles);
export const IconFile = icon(FileText);
export const IconSearch = icon(Search);
export const IconStar = icon(Star);
export const IconExternal = icon(ExternalLink);
export const IconEye = icon(Eye);
export const IconEyeOff = icon(EyeOff);
export const IconSortDesc = icon(ArrowDownWideNarrow);
export const IconSortAsc = icon(ArrowUpNarrowWide);
export const IconFolderPlus = icon(FolderPlus);
export const IconMore = icon(Ellipsis);
export const IconFolderInput = icon(FolderInput);
export const IconCopy = icon(Copy);
export const IconBack = icon(ArrowLeft);
export const IconLayout = icon(LayoutGrid);
export const IconPlay = icon(Play);
export const IconHistory = icon(History);
export const IconInbox = icon(Inbox);
export const IconLock = icon(Lock);
export const IconGlobe = icon(Globe);
export const IconInfo = icon(Info);
export const IconFolderOpen = icon(FolderOpen);
export const IconUpload = icon(Upload);

export function IconStop({ className }: IconProps) {
  return <Square className={iconClass(className)} fill="currentColor" strokeWidth={0} aria-hidden />;
}
