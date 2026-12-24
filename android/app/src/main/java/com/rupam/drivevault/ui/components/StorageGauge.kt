package com.rupam.drivevault.ui.components

import androidx.compose.animation.*
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.Storage
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.rupam.drivevault.model.FileCategoryType
import com.rupam.drivevault.model.StorageStats
import java.util.Locale

private data class GaugeSegment(
    val type: FileCategoryType,
    val label: String,
    val formattedSize: String,
    val color: Color,
    val weight: Float
)

private fun parseFormattedSizeBytes(sizeText: String): Double {
    val parts = sizeText.trim().split(" ")
    if (parts.size < 2) return 0.0
    val num = parts[0].toDoubleOrNull() ?: return 0.0
    return when (parts[1].uppercase(Locale.US)) {
        "B", "BYTES" -> num
        "KB" -> num * 1024.0
        "MB" -> num * 1024.0 * 1024.0
        "GB" -> num * 1024.0 * 1024.0 * 1024.0
        "TB" -> num * 1024.0 * 1024.0 * 1024.0 * 1024.0
        else -> 0.0
    }
}

private fun formatExactFreeSpace(freeBytes: Long): String {
    if (freeBytes <= 0L) return "0 B free"
    val tb = 1024.0 * 1024.0 * 1024.0 * 1024.0
    val gb = 1024.0 * 1024.0 * 1024.0
    val mb = 1024.0 * 1024.0
    return when {
        freeBytes >= tb -> String.format(Locale.US, "%.2f TB free", freeBytes / tb)
        freeBytes >= gb -> String.format(Locale.US, "%.2f GB free", freeBytes / gb)
        else -> String.format(Locale.US, "%.1f MB free", freeBytes / mb)
    }
}

@Composable
fun StorageGauge(
    storageStats: StorageStats,
    isSyncing: Boolean = false,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    val isReady = !isSyncing && storageStats.totalBytes > 0L
    val usedGb = storageStats.usedBytes.toDouble() / (1024.0 * 1024.0 * 1024.0)
    val totalGb = storageStats.totalBytes.toDouble() / (1024.0 * 1024.0 * 1024.0)
    val freeBytes = (storageStats.totalBytes - storageStats.usedBytes).coerceAtLeast(0L)

    // Cohesive Cobalt -> Indigo -> Sky -> Cyan -> Teal -> Violet -> Slate breakdown segments
    val segments = remember(storageStats.categories) {
        val colorMap = mapOf(
            FileCategoryType.IMAGE to Color(0xFF2563EB),
            FileCategoryType.VIDEO to Color(0xFF6366F1),
            FileCategoryType.DOCUMENT to Color(0xFF38BDF8),
            FileCategoryType.AUDIO to Color(0xFF22D3EE),
            FileCategoryType.APK to Color(0xFF2DD4BF),
            FileCategoryType.ARCHIVE to Color(0xFF8B5CF6),
            FileCategoryType.OTHER to Color(0xFF94A3B8)
        )
        val labelMap = mapOf(
            FileCategoryType.IMAGE to "Images",
            FileCategoryType.VIDEO to "Videos",
            FileCategoryType.DOCUMENT to "Docs",
            FileCategoryType.AUDIO to "Audio",
            FileCategoryType.APK to "APKs",
            FileCategoryType.ARCHIVE to "Archives",
            FileCategoryType.OTHER to "Other"
        )
        val raw = storageStats.categories
            .filter { it.type != FileCategoryType.FOLDER }
            .mapNotNull { cat ->
                val bytes = parseFormattedSizeBytes(cat.formattedSize)
                if (bytes > 0.0) {
                    Triple(cat, bytes, colorMap[cat.type] ?: Color(0xFF94A3B8))
                } else null
            }
        val total = raw.sumOf { it.second }.coerceAtLeast(1.0)
        raw.map { (cat, bytes, col) ->
            GaugeSegment(
                type = cat.type,
                label = labelMap[cat.type] ?: cat.title,
                formattedSize = cat.formattedSize,
                color = col,
                weight = ((bytes / total).toFloat()).coerceAtLeast(0.03f)
            )
        }
    }

    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(24.dp),
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline.copy(alpha = 0.45f)),
        shadowElevation = 1.dp,
        modifier = modifier.fillMaxWidth()
    ) {
        Column(
            modifier = Modifier
                .padding(18.dp)
                .fillMaxWidth()
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.Top
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    modifier = Modifier.weight(1f)
                ) {
                    Surface(
                        shape = RoundedCornerShape(14.dp),
                        color = MaterialTheme.colorScheme.primary.copy(alpha = 0.12f),
                        modifier = Modifier.size(42.dp)
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(
                                imageVector = Icons.Rounded.Storage,
                                contentDescription = "Storage",
                                tint = MaterialTheme.colorScheme.primary,
                                modifier = Modifier.size(20.dp)
                            )
                        }
                    }

                    Column {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            Text(
                                text = "Storage Used",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                fontWeight = FontWeight.Medium
                            )
                            Icon(
                                imageVector = Icons.Rounded.ChevronRight,
                                contentDescription = "Details",
                                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.size(14.dp)
                            )

                            if (!isReady) {
                                Surface(
                                    shape = RoundedCornerShape(50),
                                    color = MaterialTheme.colorScheme.primary.copy(alpha = 0.12f)
                                ) {
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                                        modifier = Modifier.padding(horizontal = 7.dp, vertical = 2.dp)
                                    ) {
                                        CircularProgressIndicator(
                                            strokeWidth = 1.5.dp,
                                            color = MaterialTheme.colorScheme.primary,
                                            modifier = Modifier.size(8.dp)
                                        )
                                        Text(
                                            text = "Syncing",
                                            color = MaterialTheme.colorScheme.primary,
                                            fontSize = 10.sp,
                                            fontWeight = FontWeight.SemiBold
                                        )
                                    }
                                }
                            } else {
                                Surface(
                                    shape = RoundedCornerShape(50),
                                    color = Color(0xFF10B981).copy(alpha = 0.12f)
                                ) {
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                                        modifier = Modifier.padding(horizontal = 7.dp, vertical = 2.dp)
                                    ) {
                                        Box(
                                            modifier = Modifier
                                                .size(5.dp)
                                                .clip(CircleShape)
                                                .background(Color(0xFF10B981))
                                        )
                                        Text(
                                            text = "Synced",
                                            color = Color(0xFF10B981),
                                            fontSize = 10.sp,
                                            fontWeight = FontWeight.SemiBold
                                        )
                                    }
                                }
                            }
                        }

                        Spacer(modifier = Modifier.height(2.dp))

                        if (isReady) {
                            Row(
                                verticalAlignment = Alignment.Bottom,
                                horizontalArrangement = Arrangement.spacedBy(4.dp)
                            ) {
                                Text(
                                    text = String.format(Locale.US, "%.1f GB", usedGb),
                                    style = MaterialTheme.typography.headlineSmall,
                                    fontWeight = FontWeight.Bold,
                                    color = MaterialTheme.colorScheme.onSurface
                                )
                                Text(
                                    text = if (totalGb >= 1024.0) {
                                        String.format(Locale.US, "/ %.0f TB", totalGb / 1024.0)
                                    } else {
                                        String.format(Locale.US, "/ %.0f GB", totalGb)
                                    },
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    modifier = Modifier.padding(bottom = 3.dp)
                                )
                            }
                        } else {
                            Text(
                                text = "Syncing Drive...",
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.Bold,
                                color = MaterialTheme.colorScheme.onSurface
                            )
                        }
                    }
                }

                // Right column: % Full + exact free space
                AnimatedVisibility(
                    visible = isReady,
                    enter = fadeIn(tween(250)),
                    exit = fadeOut(tween(200))
                ) {
                    Column(
                        horizontalAlignment = Alignment.End,
                        verticalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Surface(
                            shape = RoundedCornerShape(50),
                            color = MaterialTheme.colorScheme.primary.copy(alpha = 0.12f)
                        ) {
                            Text(
                                text = String.format(Locale.US, "%.1f%% Full", storageStats.usedPercentage),
                                color = MaterialTheme.colorScheme.primary,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                            )
                        }
                        Text(
                            text = formatExactFreeSpace(freeBytes),
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Medium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            }

            Spacer(modifier = Modifier.height(14.dp))

            // Multi-Color Category Breakdown Bar (or indeterminate syncing indicator)
            if (isReady) {
                Surface(
                    shape = RoundedCornerShape(50),
                    color = MaterialTheme.colorScheme.surfaceVariant,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(11.dp)
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(2.dp),
                        horizontalArrangement = Arrangement.spacedBy(2.dp)
                    ) {
                        if (segments.isNotEmpty()) {
                            segments.forEachIndexed { index, seg ->
                                val shape = when {
                                    segments.size == 1 -> RoundedCornerShape(50)
                                    index == 0 -> RoundedCornerShape(topStart = 50.dp, bottomStart = 50.dp)
                                    index == segments.lastIndex -> RoundedCornerShape(topEnd = 50.dp, bottomEnd = 50.dp)
                                    else -> RoundedCornerShape(2.dp)
                                }
                                Box(
                                    modifier = Modifier
                                        .weight(seg.weight)
                                        .fillMaxHeight()
                                        .clip(shape)
                                        .background(seg.color)
                                )
                            }
                        } else {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth(if (storageStats.usedBytes > 0L) 0.06f else 0f)
                                    .fillMaxHeight()
                                    .clip(RoundedCornerShape(50))
                                    .background(MaterialTheme.colorScheme.primary)
                            )
                        }
                    }
                }

                if (segments.isNotEmpty()) {
                    Spacer(modifier = Modifier.height(10.dp))
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        segments.take(4).forEach { seg ->
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(4.dp)
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(7.dp)
                                        .clip(CircleShape)
                                        .background(seg.color)
                                )
                                Text(
                                    text = "${seg.label} ${seg.formattedSize}",
                                    fontSize = 10.sp,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    fontWeight = FontWeight.Medium,
                                    maxLines = 1
                                )
                            }
                        }
                    }
                }
            } else {
                LinearProgressIndicator(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(8.dp)
                        .clip(RoundedCornerShape(50)),
                    color = MaterialTheme.colorScheme.primary,
                    trackColor = MaterialTheme.colorScheme.surfaceVariant
                )
            }
        }
    }
}
