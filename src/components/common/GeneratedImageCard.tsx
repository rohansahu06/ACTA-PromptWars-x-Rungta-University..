import { Download, ExternalLink, Image as ImageIcon } from 'lucide-react';
import { resolveApiUrl } from '../../services/api';
import type { GeneratedImageArtifact } from '../../shared/types';
import { formatFileSize } from '../../utils/fileAttachment';

export function GeneratedImageCard({ image }: { image: GeneratedImageArtifact }) {
  const displaySrc = image.dataUrl || resolveApiUrl(image.imageUrl);
  const downloadHref = image.dataUrl || resolveApiUrl(image.downloadUrl);
  const ext =
    image.mimeType === 'image/jpeg' ? 'jpg' : image.mimeType === 'image/webp' ? 'webp' : 'png';
  const fileName = `acta-image-${image.id}.${ext}`;

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-white/[0.1] dark:bg-[#13161c]">
      <div className="relative bg-slate-950/90">
        <img
          src={displaySrc}
          alt={image.prompt}
          referrerPolicy="no-referrer"
          className="max-h-[460px] w-full object-contain"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 dark:border-white/[0.06]">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-500/15 text-blue-600 dark:text-blue-400">
            <ImageIcon className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-slate-900 dark:text-zinc-100">
              {image.prompt}
            </p>
            <p className="font-mono text-[11px] text-slate-500 dark:text-zinc-400">
              {image.aspectRatio} · {formatFileSize(image.sizeBytes)} · {image.model}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <a
            href={displaySrc}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-white/[0.1] dark:bg-[#0e1117] dark:text-zinc-200 dark:hover:bg-white/[0.06]"
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Open</span>
          </a>

          <a
            href={downloadHref}
            download={fileName}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-500"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Download</span>
          </a>
        </div>
      </div>
    </div>
  );
}
