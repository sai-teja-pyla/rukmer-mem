import { X } from 'lucide-react';
import { PrimaryButton } from '../../components/console/ui';

export function CreateKeyModal({
  name,
  secret,
  error,
  busy,
  copied,
  onName,
  onClose,
  onCreate,
  onCopy,
}: {
  name: string;
  secret: string;
  error: string;
  busy: boolean;
  copied: boolean;
  onName: (value: string) => void;
  onClose: () => void;
  onCreate: () => void;
  onCopy: () => void;
}) {
  return (
    <div className="fixed inset-0 z-40 bg-black/50 flex items-center justify-center p-4">
      <div role="dialog" aria-labelledby="create-key-title" className="w-full max-w-md rounded-xl border border-white/[0.1] bg-[#161618] p-4">
        <div className="flex items-center justify-between mb-3">
          <p id="create-key-title" className="text-[15px] font-medium text-white">
            Create API key
          </p>
          <button type="button" onClick={onClose} aria-label="Close">
            <X size={16} className="text-zinc-500" />
          </button>
        </div>
        <input
          value={name}
          onChange={(e) => onName(e.target.value)}
          placeholder="Key name"
          className="w-full h-9 px-3 rounded-lg border border-white/[0.08] bg-[#0c0c0e] text-[13px] outline-none mb-3"
        />
        <p className="text-[12px] text-zinc-500 mb-4">The secret is shown once. Store it in your agent config.</p>
        {error ? (
          <p role="alert" className="text-[12px] text-red-300 mb-3">
            {error}
          </p>
        ) : null}
        {secret ? (
          <div className="mb-3">
            <p className="text-[12px] font-mono text-emerald-400 break-all">{secret}</p>
            <button type="button" onClick={onCopy} className="mt-2 h-8 px-3 rounded-lg border border-white/[0.08] text-[12px] text-zinc-200">
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        ) : null}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="h-8 px-3 text-[13px] text-zinc-400">
            Cancel
          </button>
          <PrimaryButton disabled={busy} onClick={onCreate}>
            {busy ? 'Creating…' : 'Create'}
          </PrimaryButton>
        </div>
      </div>
    </div>
  );
}
