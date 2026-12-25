import { createContext, useContext } from 'react';
export type Language = 'en' | 'bn';
export const LanguageContext = createContext<Language>('en');
export function useCopy() {
  const language = useContext(LanguageContext);
  return (english: string, bengali: string) =>
    language === 'bn' ? bengali : english;
}
