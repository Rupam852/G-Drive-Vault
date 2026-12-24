package com.rupam.drivevault.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.rupam.drivevault.cast.CastManager
import com.rupam.drivevault.model.DriveFile
import com.rupam.drivevault.model.FileCategoryType
import com.rupam.drivevault.ui.theme.BluePrimary

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FileActionBottomSheet(
    file: DriveFile,
    onDismiss: () -> Unit,
    onOpen: (DriveFile) -> Unit,
    onDownload: (DriveFile) -> Unit,
    onRename: (DriveFile) -> Unit,
    onMove: (DriveFile) -> Unit = {},
    onToggleStar: (DriveFile) -> Unit,
    onShare: (DriveFile) -> Unit,
    onDelete: (DriveFile) -> Unit,
    onViewDetails: (DriveFile) -> Unit,
    onCast: (DriveFile) -> Unit = {}
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val iconColor = getCategoryColor(file.type)
    val isFolder = file.type == FileCategoryType.FOLDER
    val isWifiConnected by CastManager.isWifiConnected.collectAsState()
    val isCasting by CastManager.isCasting.collectAsState()
    val castDeviceName by CastManager.connectedDeviceName.collectAsState()
    val isCastable = file.type == FileCategoryType.VIDEO || file.type == FileCategoryType.AUDIO || file.type == FileCategoryType.IMAGE

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp),
        containerColor = MaterialTheme.colorScheme.surface,
        dragHandle = {
            Surface(
                modifier = Modifier.padding(top = 12.dp, bottom = 6.dp),
                color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.3f),
                shape = RoundedCornerShape(10.dp)
            ) {
                Box(modifier = Modifier.size(width = 38.dp, height = 4.dp))
            }
        }
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 20.dp)
                .padding(bottom = 28.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            // ── File Header Info Card ──
            Surface(
                shape = RoundedCornerShape(18.dp),
                color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.55f),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline.copy(alpha = 0.25f)),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier.padding(12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = iconColor.copy(alpha = 0.12f),
                        modifier = Modifier.size(42.dp)
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(
                                imageVector = getCategoryIcon(file.type),
                                contentDescription = null,
                                tint = iconColor,
                                modifier = Modifier.size(22.dp)
                            )
                        }
                    }
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = file.name,
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.Bold,
                            color = MaterialTheme.colorScheme.onSurface,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                        Spacer(modifier = Modifier.height(2.dp))
                        Text(
                            text = if (file.date.isNotBlank()) "${file.size} • ${file.date}" else file.size,
                            style = MaterialTheme.typography.bodySmall,
                            fontSize = 11.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            }

            // ── Quick Action Row (4 Primary Actions: Preview/Open, Save/ZIP, Share, Star) ──
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                QuickActionTile(
                    icon = if (isFolder) Icons.Rounded.FolderOpen else Icons.Rounded.Visibility,
                    label = if (isFolder) "Open" else "Preview",
                    tint = Color(0xFF3B82F6),
                    onClick = { onDismiss(); onOpen(file) },
                    modifier = Modifier.weight(1f)
                )
                QuickActionTile(
                    icon = if (isFolder) Icons.Rounded.FolderZip else Icons.Rounded.Download,
                    label = if (isFolder) "ZIP" else "Save",
                    tint = if (isFolder) Color(0xFFF59E0B) else Color(0xFF14B8A6),
                    onClick = { onDismiss(); onDownload(file) },
                    modifier = Modifier.weight(1f)
                )
                QuickActionTile(
                    icon = Icons.Rounded.Share,
                    label = "Share",
                    tint = Color(0xFF10B981),
                    onClick = { onDismiss(); onShare(file) },
                    modifier = Modifier.weight(1f)
                )
                QuickActionTile(
                    icon = if (file.starred) Icons.Rounded.Star else Icons.Rounded.StarOutline,
                    label = if (file.starred) "Starred" else "Star",
                    tint = Color(0xFFF59E0B),
                    isHighlighted = file.starred,
                    onClick = { onDismiss(); onToggleStar(file) },
                    modifier = Modifier.weight(1f)
                )
            }

            HorizontalDivider(color = MaterialTheme.colorScheme.outline.copy(alpha = 0.18f))

            // ── Compact Secondary Actions ──
            Column(
                modifier = Modifier.fillMaxWidth(),
                verticalArrangement = Arrangement.spacedBy(2.dp)
            ) {
                if (isCastable) {
                    val castSubtitle = when {
                        isCasting -> "Casting to ${castDeviceName ?: "TV"}"
                        isWifiConnected -> "Smart TV / Chromecast ready"
                        else -> "Connect to Wi-Fi or Hotspot"
                    }
                    CompactActionRow(
                        icon = if (isCasting) Icons.Rounded.CastConnected else Icons.Rounded.Cast,
                        title = if (isCasting) "Casting to TV" else "Cast to TV",
                        subtitle = castSubtitle,
                        iconTint = if (isWifiConnected || isCasting) BluePrimary else MaterialTheme.colorScheme.onSurface.copy(alpha = 0.38f),
                        enabled = isWifiConnected || isCasting,
                        onClick = { onDismiss(); onCast(file) }
                    )
                }

                CompactActionRow(
                    icon = Icons.Rounded.DriveFileRenameOutline,
                    title = "Rename",
                    iconTint = Color(0xFF6366F1),
                    onClick = { onDismiss(); onRename(file) }
                )

                CompactActionRow(
                    icon = Icons.Rounded.DriveFileMove,
                    title = "Move to Folder",
                    iconTint = Color(0xFFF97316),
                    onClick = { onDismiss(); onMove(file) }
                )

                CompactActionRow(
                    icon = Icons.Rounded.Info,
                    title = "Details & Info",
                    iconTint = Color(0xFFF59E0B),
                    onClick = { onDismiss(); onViewDetails(file) }
                )

                HorizontalDivider(
                    color = MaterialTheme.colorScheme.outline.copy(alpha = 0.15f),
                    modifier = Modifier.padding(vertical = 4.dp)
                )

                CompactActionRow(
                    icon = Icons.Rounded.DeleteOutline,
                    title = "Move to Trash",
                    iconTint = MaterialTheme.colorScheme.error,
                    textColor = MaterialTheme.colorScheme.error,
                    onClick = { onDismiss(); onDelete(file) }
                )
            }
        }
    }
}

@Composable
private fun QuickActionTile(
    icon: ImageVector,
    label: String,
    tint: Color,
    isHighlighted: Boolean = false,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(16.dp),
        color = if (isHighlighted) tint.copy(alpha = 0.14f) else MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.5f),
        border = BorderStroke(
            1.dp,
            if (isHighlighted) tint.copy(alpha = 0.4f) else MaterialTheme.colorScheme.outline.copy(alpha = 0.25f)
        ),
        modifier = modifier
    ) {
        Column(
            modifier = Modifier.padding(vertical = 11.dp, horizontal = 6.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Icon(
                imageVector = icon,
                contentDescription = label,
                tint = tint,
                modifier = Modifier.size(20.dp)
            )
            Text(
                text = label,
                fontSize = 11.sp,
                fontWeight = FontWeight.SemiBold,
                color = if (isHighlighted) tint else MaterialTheme.colorScheme.onSurface,
                maxLines = 1
            )
        }
    }
}

@Composable
private fun CompactActionRow(
    icon: ImageVector,
    title: String,
    subtitle: String? = null,
    iconTint: Color = MaterialTheme.colorScheme.onSurface,
    textColor: Color = MaterialTheme.colorScheme.onSurface,
    enabled: Boolean = true,
    onClick: () -> Unit
) {
    Surface(
        onClick = onClick,
        enabled = enabled,
        shape = RoundedCornerShape(12.dp),
        color = Color.Transparent,
        modifier = Modifier.fillMaxWidth()
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 10.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            Surface(
                shape = RoundedCornerShape(10.dp),
                color = if (enabled) iconTint.copy(alpha = 0.12f) else MaterialTheme.colorScheme.onSurface.copy(alpha = 0.05f),
                modifier = Modifier.size(34.dp)
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(
                        imageVector = icon,
                        contentDescription = title,
                        tint = if (enabled) iconTint else MaterialTheme.colorScheme.onSurface.copy(alpha = 0.28f),
                        modifier = Modifier.size(18.dp)
                    )
                }
            }

            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = title,
                    style = MaterialTheme.typography.bodyMedium,
                    fontWeight = FontWeight.SemiBold,
                    color = if (enabled) textColor else textColor.copy(alpha = 0.38f)
                )
                if (!subtitle.isNullOrBlank()) {
                    Text(
                        text = subtitle,
                        style = MaterialTheme.typography.bodySmall,
                        fontSize = 11.sp,
                        color = if (enabled) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.28f)
                    )
                }
            }
        }
    }
}
