import { createContext, useContext } from 'react';
import type { Profile } from '../engine/types';

/**
 * The device of this start for the screens (phone spec §3.2): App provides Platform.profile; without a provider a
 * component is the laptop's, so every phone branch is `useProfile() === 'mobile'` and nothing else.
 */
export const ProfileContext = createContext<Profile>('desktop');

export function useProfile(): Profile {
  return useContext(ProfileContext);
}
