export default async function* report(events) {
  for await (const {type, data} of events) {
    if (type === 'test:pass' || type === 'test:fail') {
      yield `${JSON.stringify({type, name: data.name, skipped: Boolean(data.skip), todo: Boolean(data.todo)})}\n`;
    }
  }
}
