import { Download, Check } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useI18n } from '@/lib/i18n';

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };

export function InstallApp() {
  const { t, dir } = useI18n();
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const [installed, setInstalled] = useState(false);
  const [help, setHelp] = useState(false);
  const [ios, setIos] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const standalone = window.matchMedia('(display-mode: standalone)');
    const check = () => setInstalled(standalone.matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);
    check(); setIos(/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
    const onPrompt = (event: Event) => { event.preventDefault(); setPrompt(event as InstallPrompt); };
    const onInstalled = () => { setInstalled(true); setPrompt(null); };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    standalone.addEventListener('change', check);
    return () => { window.removeEventListener('beforeinstallprompt', onPrompt); window.removeEventListener('appinstalled', onInstalled); standalone.removeEventListener('change', check); };
  }, []);
  const install = async () => {
    if (!prompt) { setHelp(true); return; }
    setBusy(true);
    try { await prompt.prompt(); const choice = await prompt.userChoice; if (choice.outcome === 'accepted') setInstalled(true); }
    catch { setHelp(true); }
    finally { setPrompt(null); setBusy(false); }
  };
  return <>
    <Button variant="soft" className="w-full whitespace-normal" disabled={installed || busy} onClick={() => void install()}>{installed ? <Check /> : <Download />}{t(installed ? 'installStandalone' : 'installApp')}</Button>
    <Dialog open={help} onOpenChange={setHelp}><DialogContent dir={dir} className="max-w-[calc(100%-2rem)] bg-panel text-foreground sm:max-w-md"><DialogHeader><DialogTitle className="text-start">{t('installTitle')}</DialogTitle><DialogDescription className="pt-3 text-start leading-relaxed">{t(ios ? 'installIos' : 'installAndroid')}</DialogDescription></DialogHeader></DialogContent></Dialog>
  </>;
}