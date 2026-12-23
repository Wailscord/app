export function queueWrite(queue: Map<string, Promise<void>>, id: string, save: () => Promise<void>) {
    const previous = queue.get(id);
    const request = (previous ? previous.then(save, save) : save()).finally(() => {
        if (queue.get(id) === request) queue.delete(id);
    });
    queue.set(id, request);
    return request;
}
