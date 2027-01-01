import { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  inline?: boolean;
}

export function PWAInstallButton({ inline = false }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const buttonClass = inline
    ? 'px-3.5 py-2 text-xs font-semibold text-[#191b1d] bg-white border border-[#cfd5da] rounded hover:bg-[#f2f4f5] transition-colors cursor-pointer'
    : 'fixed bottom-2 left-2 z-10 px-2.5 py-1 text-[13px] font-sans text-white bg-black/55 hover:bg-black/75 active:bg-black/85 leading-none cursor-pointer transition-colors';

  if (isInstallable) {
    return (
      <button type="button" onClick={install} className={buttonClass}>
        Install Rubix App
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={buttonClass}
        >
          Install Rubix App
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
            <div className="w-full max-w-xs bg-white text-[#191b1d] p-5 text-sm leading-relaxed border border-[#dfe3e6] rounded-md">
              <p className="font-display font-bold mb-2">Install Rubix</p>
              <p className="text-[#4e565e]">
                1. Tap <strong>Share</strong> in Safari.
                <br />
                2. Tap <strong>Add to Home Screen</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 w-full bg-[#0074bd] hover:bg-[#0063a1] py-2 text-xs font-semibold text-white rounded cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
