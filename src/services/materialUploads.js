// Retain a confirmed Drive receipt while retrying a failed material pin.
export async function uploadMaterialBatch(tasks, { upload, pin, receipts = new WeakMap(), onProgress }) {
  const succeeded = [], failed = [];
  for (const task of tasks) {
    try {
      if (task.file.size > 30 * 1024 * 1024) throw new Error('Tệp vượt quá 30 MB.');
      let files = receipts.get(task.file);
      let receipt = files?.get(task.key);
      if (!receipt) {
        receipt = await upload(task);
        if (receipt?.status !== 'success' || !receipt.url || !receipt.fileId) throw new Error(receipt?.message || 'Máy chủ chưa xác nhận lưu tệp.');
        if (!files) { files = new Map(); receipts.set(task.file, files); }
        files.set(task.key, receipt);
      }
      if (pin) await pin(task, receipt);
      files.delete(task.key);
      succeeded.push(task);
    } catch (error) { failed.push({ task, error }); }
    onProgress?.({ current: succeeded.length + failed.length, total: tasks.length });
  }
  return { succeeded, failed };
}
