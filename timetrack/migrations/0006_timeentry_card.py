import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ('boards', '0006_shared_labels'),
        ('timetrack', '0005_metrics'),
    ]

    operations = [
        migrations.AddField(
            model_name='timeentry',
            name='card',
            field=models.ForeignKey(
                blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL,
                related_name='time_entries', to='boards.card', verbose_name='cartão do Boards',
            ),
        ),
    ]
