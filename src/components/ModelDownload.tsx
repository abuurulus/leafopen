import { Download } from 'lucide-react';
import { RICE_MODEL } from '../data/taxonomy';
import { toast } from './ui';

/**
 * Downloads the exact ONNX checkpoint the app uses, so the model can be
 * inspected or reproduced offline.
 */
export function ModelDownloadCard() {
  const download = () => {
    const href = `${import.meta.env.BASE_URL}models/rice-v1/model.onnx`;
    const anchor = document.createElement('a');
    anchor.href = href;
    anchor.download = 'leafopen-rice-v1.onnx';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    toast('Downloading the 15.8 MB ONNX checkpoint.', 'success');
  };

  return (
    <button
      type="button"
      className="btn btn-secondary"
      onClick={download}
      title={`${RICE_MODEL.name} · ${RICE_MODEL.license}`}
    >
      <Download /> Download model
    </button>
  );
}
