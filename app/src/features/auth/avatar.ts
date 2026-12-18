import {
  Wheat,
  Mountain,
  Flower,
  Sun,
  TreePine,
  UserRound,
  type LucideIcon,
} from 'lucide-react-native';

export interface PresetAvatar {
  id: string;
  label: string;
  Icon: LucideIcon;
}

export const PRESET_AVATARS: readonly PresetAvatar[] = [
  { id: 'wheat', label: '麦穗', Icon: Wheat },
  { id: 'mountain', label: '山峰', Icon: Mountain },
  { id: 'flower', label: '花朵', Icon: Flower },
  { id: 'sun', label: '太阳', Icon: Sun },
  { id: 'tree', label: '松树', Icon: TreePine },
  { id: 'user', label: '人物', Icon: UserRound },
];

export const avatarPath = (id: string) => '/app-avatars/' + id + '.svg';

export function findPresetAvatar(avatar: string | null | undefined) {
  return PRESET_AVATARS.find((item) => avatarPath(item.id) === avatar);
}