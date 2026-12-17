const test = require('node:test');
const assert = require('node:assert/strict');

test('email sender removes app-password grouping spaces before SMTP authentication', async () => {
  const nodemailerPath = require.resolve('nodemailer');
  const notifyPath = require.resolve('../lib/notify');
  const previousNodemailer = require.cache[nodemailerPath];
  const previousNotify = require.cache[notifyPath];
  const envKeys = ['MAIL_HOST', 'MAIL_PORT', 'MAIL_USERNAME', 'MAIL_PASSWORD', 'MAIL_FROM_ADDRESS'];
  const previousEnv = Object.fromEntries(envKeys.map(key => [key, process.env[key]]));
  let transportOptions;

  process.env.MAIL_HOST = 'smtp.gmail.com';
  process.env.MAIL_PORT = '587';
  process.env.MAIL_USERNAME = 'test@example.com';
  process.env.MAIL_PASSWORD = 'abcd efgh ijkl mnop';
  process.env.MAIL_FROM_ADDRESS = 'test@example.com';
  require.cache[nodemailerPath] = {
    id: nodemailerPath,
    filename: nodemailerPath,
    loaded: true,
    exports: {
      createTransport(options) {
        transportOptions = options;
        return { sendMail: async () => ({ messageId: 'test-message' }) };
      }
    }
  };
  delete require.cache[notifyPath];

  try {
    const { sendEmail } = require(notifyPath);
    const result = await sendEmail({
      to: 'recipient@example.com',
      subject: 'Test',
      html: '<p>Test</p>'
    });

    assert.equal(result.ok, true);
    assert.equal(transportOptions.auth.pass, 'abcdefghijklmnop');
    assert.equal(transportOptions.requireTLS, true);
    assert.equal(transportOptions.tls.minVersion, 'TLSv1.2');
    assert.equal(transportOptions.disableFileAccess, true);
    assert.equal(transportOptions.disableUrlAccess, true);
  } finally {
    envKeys.forEach(key => {
      if (previousEnv[key] === undefined) delete process.env[key];
      else process.env[key] = previousEnv[key];
    });
    if (previousNodemailer) require.cache[nodemailerPath] = previousNodemailer;
    else delete require.cache[nodemailerPath];
    if (previousNotify) require.cache[notifyPath] = previousNotify;
    else delete require.cache[notifyPath];
  }
});

test('email sender rejects an invalid SMTP port without creating a transport', async () => {
  const nodemailerPath = require.resolve('nodemailer');
  const notifyPath = require.resolve('../lib/notify');
  const previousNodemailer = require.cache[nodemailerPath];
  const previousNotify = require.cache[notifyPath];
  const envKeys = ['MAIL_HOST', 'MAIL_PORT', 'MAIL_USERNAME', 'MAIL_PASSWORD', 'MAIL_FROM_ADDRESS'];
  const previousEnv = Object.fromEntries(envKeys.map(key => [key, process.env[key]]));
  let transportCreated = false;

  process.env.MAIL_HOST = 'smtp.gmail.com';
  process.env.MAIL_PORT = 'invalid';
  process.env.MAIL_USERNAME = 'test@example.com';
  process.env.MAIL_PASSWORD = 'abcdefghijklmnop';
  process.env.MAIL_FROM_ADDRESS = 'test@example.com';
  require.cache[nodemailerPath] = {
    id: nodemailerPath,
    filename: nodemailerPath,
    loaded: true,
    exports: {
      createTransport() {
        transportCreated = true;
        throw new Error('Transport must not be created for an invalid port.');
      }
    }
  };
  delete require.cache[notifyPath];

  try {
    const { sendEmail } = require(notifyPath);
    const result = await sendEmail({
      to: 'recipient@example.com',
      subject: 'Test',
      html: '<p>Test</p>'
    });

    assert.equal(result.error, 'SMTP_CONFIGURATION_INVALID');
    assert.equal(transportCreated, false);
  } finally {
    envKeys.forEach(key => {
      if (previousEnv[key] === undefined) delete process.env[key];
      else process.env[key] = previousEnv[key];
    });
    if (previousNodemailer) require.cache[nodemailerPath] = previousNodemailer;
    else delete require.cache[nodemailerPath];
    if (previousNotify) require.cache[notifyPath] = previousNotify;
    else delete require.cache[notifyPath];
  }
});

test('email sender requires STARTTLS on custom SMTP ports', async () => {
  const nodemailerPath = require.resolve('nodemailer');
  const notifyPath = require.resolve('../lib/notify');
  const previousNodemailer = require.cache[nodemailerPath];
  const previousNotify = require.cache[notifyPath];
  const envKeys = ['MAIL_HOST', 'MAIL_PORT', 'MAIL_USERNAME', 'MAIL_PASSWORD', 'MAIL_FROM_ADDRESS'];
  const previousEnv = Object.fromEntries(envKeys.map(key => [key, process.env[key]]));
  let transportOptions;

  process.env.MAIL_HOST = 'smtp.example.com';
  process.env.MAIL_PORT = '2525';
  process.env.MAIL_USERNAME = 'test@example.com';
  process.env.MAIL_PASSWORD = 'abcdefghijklmnop';
  process.env.MAIL_FROM_ADDRESS = 'test@example.com';
  require.cache[nodemailerPath] = {
    id: nodemailerPath,
    filename: nodemailerPath,
    loaded: true,
    exports: {
      createTransport(options) {
        transportOptions = options;
        return { sendMail: async () => ({ messageId: 'test-message' }) };
      }
    }
  };
  delete require.cache[notifyPath];

  try {
    const { sendEmail } = require(notifyPath);
    const result = await sendEmail({
      to: 'recipient@example.com',
      subject: 'Test',
      html: '<p>Test</p>'
    });

    assert.equal(result.ok, true);
    assert.equal(transportOptions.secure, false);
    assert.equal(transportOptions.requireTLS, true);
  } finally {
    envKeys.forEach(key => {
      if (previousEnv[key] === undefined) delete process.env[key];
      else process.env[key] = previousEnv[key];
    });
    if (previousNodemailer) require.cache[nodemailerPath] = previousNodemailer;
    else delete require.cache[nodemailerPath];
    if (previousNotify) require.cache[notifyPath] = previousNotify;
    else delete require.cache[notifyPath];
  }
});
