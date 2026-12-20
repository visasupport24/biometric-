const express = require('express');
const mysql = require('mysql2/promise');
const cors = require('cors');
const path = require('path');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '50mb' }));

// ইউজার পেজ (index.html) এবং অ্যাডমিন প্যানেল (admin.html) রুট
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/admin', (req, res) => {
    res.sendFile(path.join(__dirname, 'admin.html'));
});

// Aiven MySQL কানেকশন পুল
const pool = mysql.createPool({
    uri: process.env.DATABASE_URL,
    ssl: {
        rejectUnauthorized: false
    },
    waitForConnections: true,
    connectionLimit: 10
});

// অনুমোদিত আবেদনকারীদের বায়োমেট্রিক টেবিল তৈরি
async function initDB() {
    try {
        const connection = await pool.getConnection();
        const createTableQuery = `
            CREATE TABLE IF NOT EXISTS approved_biometrics (
                id INT AUTO_INCREMENT PRIMARY KEY,
                application_no VARCHAR(100) UNIQUE NOT NULL,
                dob VARCHAR(50) NOT NULL,
                status VARCHAR(20) DEFAULT 'PENDING',
                face_image LONGTEXT,
                fingerprints_json LONGTEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                submitted_at TIMESTAMP NULL
            );
        `;
        await connection.query(createTableQuery);
        connection.release();
        console.log("✅ Aiven MySQL কানেক্টেড এবং approved_biometrics টেবিল প্রস্তুত!");
    } catch (err) {
        console.error("❌ ডেটাবেস কানেকশন ত্রুটি:", err);
    }
}
initDB();

// [অ্যাডমিন API] নতুন আবেদন নম্বর ও জন্মতারিখ অনুমোদন করা
app.post('/api/admin/approve', async (req, res) => {
    const { applicationNo, dob, adminPass } = req.body;
    
    // সাধারণ নিরাপত্তা পাসওয়ার্ড (চাইলে পরিবর্তন করতে পারেন)
    if (adminPass !== 'admin123') {
        return res.status(401).json({ success: false, message: "❌ ভুল অ্যাডমিন পাসওয়ার্ড!" });
    }
    if (!applicationNo || !dob) {
        return res.status(400).json({ success: false, message: "আবেদন নম্বর এবং জন্মতারিখ দিন।" });
    }

    try {
        const query = `
            INSERT INTO approved_biometrics (application_no, dob, status) 
            VALUES (?, ?, 'PENDING')
            ON DUPLICATE KEY UPDATE dob = VALUES(dob)
        `;
        await pool.query(query, [applicationNo.trim(), dob.trim()]);
        res.json({ success: true, message: `✅ আবেদন নম্বর (${applicationNo}) বায়োমেট্রিকের জন্য অনুমোদিত হয়েছে!` });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, message: "ডেটাবেসে সেভ করতে সমস্যা হয়েছে।" });
    }
});

// [অ্যাডমিন API] সব আবেদনকারীর তালিকা দেখা
app.get('/api/admin/list', async (req, res) => {
    try {
        const [rows] = await pool.query(
            'SELECT id, application_no, dob, status, created_at, submitted_at FROM approved_biometrics ORDER BY id DESC'
        );
        res.json({ success: true, list: rows });
    } catch (err) {
        res.status(500).json({ success: false, message: "তালিকা লোড করা যাচ্ছে না।" });
    }
});

// [অ্যাডমিন API] নির্দিষ্ট আবেদনকারীর মুখের ছবি ও ১০ আঙুলের ছাপ দেখা
app.get('/api/admin/details/:id', async (req, res) => {
    try {
        const [rows] = await pool.query('SELECT * FROM approved_biometrics WHERE id = ?', [req.params.id]);
        if (rows.length === 0) return res.status(404).json({ success: false, message: "তথ্য পাওয়া যায়নি।" });
        res.json({ success: true, applicant: rows[0] });
    } catch (err) {
        res.status(500).json({ success: false, message: "ডেটা লোড করতে সমস্যা হয়েছে।" });
    }
});

// [ইউজার API] বায়োমেট্রিক শুরুর আগে আবেদন নম্বর ও জন্মতারিখ যাচাই করা
app.post('/api/verify-applicant', async (req, res) => {
    const { applicationNo, dob } = req.body;
    if (!applicationNo || !dob) {
        return res.status(400).json({ success: false, message: "আবেদন নম্বর ও জন্মতারিখ দিন।" });
    }

    try {
        const [rows] = await pool.query(
            'SELECT * FROM approved_biometrics WHERE application_no = ? AND dob = ?',
            [applicationNo.trim(), dob.trim()]
        );

        if (rows.length === 0) {
            return res.status(403).json({ 
                success: false, 
                message: "⛔ দুঃখিত! এই আবেদন নম্বর ও জন্মতারিখ অ্যাডমিন কর্তৃক অনুমোদিত নয়।" 
            });
        }

        if (rows[0].status === 'COMPLETED') {
            return res.status(403).json({ 
                success: false, 
                message: "⚠️ এই আবেদন নম্বরের বায়োমেট্রিক ইতিমধ্যে সম্পন্ন হয়ে গেছে!" 
            });
        }

        res.json({ success: true, message: "✅ যাচাই সফল! এখন মুখের ছবি ও ১০ আঙুলের ছাপ দিন।" });
    } catch (err) {
        res.status(500).json({ success: false, message: "সার্ভার ত্রুটি হয়েছে।" });
    }
});

// [ইউজার API] শুধুমাত্র অনুমোদিত আবেদনকারীর বায়োমেট্রিক সেভ করা
app.post('/api/register', async (req, res) => {
    const { applicationNo, dob, face, fingerprints } = req.body;

    if (!applicationNo || !dob || !face || !fingerprints || Object.keys(fingerprints).length < 10) {
        return res.status(400).json({ 
            success: false, 
            message: "মুখের ছবি এবং ১০টি আঙুলের সবগুলো ছাপ দিন।" 
        });
    }

    try {
        // আবারও চেক করা যে সে অনুমোদিত কি না
        const [rows] = await pool.query(
            'SELECT * FROM approved_biometrics WHERE application_no = ? AND dob = ? AND status = "PENDING"',
            [applicationNo.trim(), dob.trim()]
        );

        if (rows.length === 0) {
            return res.status(403).json({ 
                success: false, 
                message: "⛔ অননুমোদিত আবেদন অথবা ইতিমধ্যে সম্পন্ন হয়েছে!" 
            });
        }

        const fingerprintsStr = JSON.stringify(fingerprints);
        const updateQuery = `
            UPDATE approved_biometrics 
            SET face_image = ?, fingerprints_json = ?, status = 'COMPLETED', submitted_at = NOW()
            WHERE application_no = ? AND dob = ?
        `;
        await pool.query(updateQuery, [face, fingerprintsStr, applicationNo.trim(), dob.trim()]);
        
        res.json({ success: true, message: "🎉 আপনার বায়োমেট্রিক সফলভাবে সম্পন্ন ও সংরক্ষিত হয়েছে!" });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, message: "সার্ভারে ডেটা সেভ করতে সমস্যা হয়েছে।" });
    }
});

app.listen(PORT, () => {
    console.log(`🚀 সার্ভার চলছে পোর্ট ${PORT}-এ`);
});
