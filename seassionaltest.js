const express = require('express');
const cron = require('node-cron');
const nodemailer = require('nodemailer');
const pool = require('./dbconfig'); // Assumes mysql2/promise config

const router = express.Router();

const seasonalTests = {
  summer: [
    { id: 1, name: "Fasting Blood Sugar (FBS)", useCase: "Monitor diabetes risk, especially with heat-induced stress and diet change." },
    { id: 2, name: "Post Prandial Blood Sugar (PPBS)", useCase: "Evaluates glucose handling after meals, which may vary in hot weather." },
    { id: 3, name: "Random Blood Sugar (RBS)", useCase: "Quick sugar check to assess dehydration or stress-related spikes." },
    { id: 14, name: "Creatinine", useCase: "Kidney function test affected by dehydration." },
    { id: 15, name: "Blood Urea", useCase: "Monitors hydration and kidney filtration efficiency." },
    { id: 16, name: "Blood Urea Nitrogen (BUN)", useCase: "Detects renal issues aggravated by summer heat." },
    { id: 17, name: "Urine Routine Examination", useCase: "Detects infections or dehydration effects." },
    { id: 27, name: "Urine Test", useCase: "Basic hydration and kidney screening." },
    { id: 28, name: "X-Ray", useCase: "Helps identify lung infections or chest discomforts in heat." },
    { id: 30, name: "Electrocardiogram (ECG)", useCase: "Detects heart strain due to electrolyte imbalance or dehydration." }
  ],
  rainy: [
    { id: 23, name: "Complete Blood Count (CBC)", useCase: "Detects infections and platelet count changes in viral fevers." },
    { id: 24, name: "Complete Blood Picture", useCase: "Detailed blood analysis for infections and deficiencies." },
    { id: 31, name: "Dengue NS1 Antigen", useCase: "Early detection of dengue virus." },
    { id: 32, name: "Malaria Antigen", useCase: "Detects malaria parasite, common in rainy season." },
    { id: 33, name: "HIV Screening", useCase: "General screening recommended during seasonal outbreaks." },
    { id: 34, name: "Hepatitis B Surface Antigen (HBsAg)", useCase: "Detects hepatitis B — vital in infection-prone monsoon season." },
    { id: 35, name: "Other", useCase: "Custom or location-specific seasonal infections." }
  ],
  winter: [
    { id: 4, name: "HbA1c (Glycated Hemoglobin)", useCase: "Long-term blood sugar control evaluation." },
    { id: 5, name: "Thyroid Stimulating Hormone (TSH)", useCase: "Cold weather may worsen hypothyroid symptoms." },
    { id: 6, name: "Triiodothyronine (T3 Total)", useCase: "Thyroid hormone measurement." },
    { id: 7, name: "Thyroxine (T4 Total)", useCase: "Thyroid function analysis." },
    { id: 8, name: "Thyroid Profile (T3, T4, TSH)", useCase: "Comprehensive thyroid screening." },
    { id: 9, name: "Lipid Profile", useCase: "Monitors cholesterol levels that rise in winter." },
    { id: 10, name: "Total Cholesterol", useCase: "Assesses cardiovascular health." },
    { id: 11, name: "LDL Cholesterol", useCase: "Monitors 'bad' cholesterol." },
    { id: 12, name: "HDL Cholesterol", useCase: "Monitors 'good' cholesterol." },
    { id: 13, name: "Triglycerides", useCase: "Detects fat buildup from winter diets." },
    { id: 18, name: "Liver Function Test (LFT)", useCase: "Detects liver issues related to rich winter foods." },
    { id: 19, name: "Bilirubin (Total, Direct, Indirect)", useCase: "Screens for jaundice or liver dysfunction." },
    { id: 20, name: "SGPT (ALT)", useCase: "Checks liver enzyme activity." },
    { id: 21, name: "SGOT (AST)", useCase: "Supports LFT by measuring enzyme levels." },
    { id: 22, name: "Alkaline Phosphatase", useCase: "Liver and bone health indicator." },
    { id: 25, name: "Vitamin D (25-Hydroxy)", useCase: "Low sun exposure in winter causes deficiencies." },
    { id: 26, name: "Vitamin B12", useCase: "Detects fatigue and nerve issues from poor diet." },
    { id: 29, name: "Ultrasound Abdomen", useCase: "Detects fatty liver, gallstones — common in winter." }
  ]
};

// Nodemailer transporter
const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: 'sriramvasamsetti0804@gmail.com', // use your actual Gmail
    pass: 'jiqp cxyc uvzb ubgx' // use App Password from Google
  }
});

// Cron Job – Runs on 1st day of each month at 10:00 AM
cron.schedule('0 10 1 * *', async () => {
  const month = new Date().getMonth() + 1;

  let seasonKey = 'summer';
  if (month >= 3 && month <= 6) {
    seasonKey = 'summer';
  } else if (month >= 7 && month <= 10) {
    seasonKey = 'rainy';
  } else {
    seasonKey = 'winter';
  }

  try {
    const [rows] = await pool.query('SELECT email FROM reports WHERE email IS NOT NULL');

    for (const row of rows) {
      const mailOptions = {
        from: 'santhosh49451@gmail.com',
        to: row.email,
        subject: `Recommended Seasonal Tests for ${seasonKey.toUpperCase()}`,
        html: `
          <h2>Seasonal Test Recommendations – ${seasonKey.toUpperCase()}</h2>
          <ul>
            ${seasonalTests[seasonKey].map(test =>
              `<li><strong>${test.name}</strong>: ${test.useCase}</li>`
            ).join('')}
          </ul>
          <p>Stay healthy! — Miqropulse Diagnostics</p>
        `
      };

      await transporter.sendMail(mailOptions);
      console.log(`Email sent to ${row.email}`);
    }
  } catch (error) {
    console.error('Email cron error:', error.message);
  }
});

module.exports = router;
