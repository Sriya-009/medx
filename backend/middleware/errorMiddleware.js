const multer = require("multer");

const notFound = (req, res) => res.status(404).json({ message: "Route not found" });

const errorHandler = (error, req, res, next) => {
  if (process.env.NODE_ENV !== "test") {
    console.error("Internal Server Error:", error.message || error);
  }

  // Handle Multer upload errors
  if (error instanceof multer.MulterError) {
    if (error.code === "LIMIT_FILE_SIZE") {
      return res.status(400).json({ message: "File exceeds maximum size limit of 10MB" });
    }
    return res.status(400).json({ message: `File upload error: ${error.message}` });
  }

  // Handle custom file filter errors
  if (error.message && error.message.includes("Invalid file type")) {
    return res.status(400).json({ message: error.message });
  }

  // Handle MySQL errors
  if (error.code === "ER_DUP_ENTRY") {
    return res.status(409).json({ message: "A resource with these details already exists" });
  }

  if (error.code === "ER_NO_REFERENCED_ROW_2") {
    return res.status(400).json({ message: "Referenced resource does not exist" });
  }

  return res.status(500).json({
    message: process.env.NODE_ENV === "production" ? "Internal server error" : (error.message || "Internal server error")
  });
};

module.exports = { notFound, errorHandler };
