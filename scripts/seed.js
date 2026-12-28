if (process.env.DREVO_ENV !== 'preview') throw Error('Preview only');
const { seed } = await import('./demo.js');
await seed();
