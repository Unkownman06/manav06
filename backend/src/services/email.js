const nodemailer = require('nodemailer');

const configured = () => Boolean(process.env.EMAIL_USER && process.env.EMAIL_PASS);

const sendOtpEmail = async ({ recipient, otp }) => {
  if (!configured()) {
    if (process.env.NODE_ENV === 'production') throw new Error('Email delivery is not configured. Set EMAIL_USER and EMAIL_PASS.');
    console.warn(`[DEV ONLY] Email is not configured; verification code for ${recipient}: ${otp}`);
    return { mode: 'development-console' };
  }

  const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS }
  });
  await transporter.sendMail({
    from: process.env.DEFAULT_FROM_EMAIL || `FraudShield <${process.env.EMAIL_USER}>`,
    to: recipient,
    subject: 'Your FraudShield verification code',
    text: `Your FraudShield verification code is ${otp}. It expires in 5 minutes. Do not share this code.`,
    html: `<p>Your FraudShield verification code is</p><p style="font-size:24px;font-weight:700;letter-spacing:4px">${otp}</p><p>It expires in 5 minutes. Do not share this code.</p>`
  });
  return { mode: 'gmail-smtp' };
};

module.exports = { sendOtpEmail };
